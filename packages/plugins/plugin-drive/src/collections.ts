import type {
  CollectionConfig,
  DocID,
  Field,
  FieldAccess,
  FieldHook,
  FrogBotRequest,
} from 'frogbot';
import { FROGBOT_QUEUE, hashUpload, ValidationError } from 'frogbot';
import { Forbidden } from 'payload';

import { canFileInto, driveAccess } from './access.js';
import { relationId } from './entry.js';
import { driveError } from './errors.js';
import {
  activeKinds,
  ancestors,
  collectionOf,
  type DriveItemDoc,
  type DriveRuntime,
  parentOf,
  patchVersions,
  sharingOf,
  TEXT_TASK,
  trimPeople,
} from './runtime.js';
import type { DriveItemKind } from './types.js';
import { forgetVisible } from './visible.js';

/** Set by Drive's own purge and restore, the only paths allowed past these guards. */
export const PURGE_CONTEXT_KEY = 'drivePurge';

export const RESTORE_CONTEXT_KEY = 'driveRestore';

const RESERVED = ['share', 'owner', 'viewers', 'editors', 'everyone', 'driveStamped'];

const FILE_RESERVED = ['name', 'sha256', 'text'];

function shareAccess(runtime: DriveRuntime, kind: DriveItemKind): FieldAccess {
  return async ({ req, id, data, doc }) => {
    if (doc?.deletedAt) return false;

    if (!runtime.canShare) return true;

    if (id !== undefined) return runtime.canShare({ req, item: { kind, id } });

    const parent = relationId(data?.[runtime.folderField]);

    return parent === undefined
      ? false
      : runtime.canShare({ req, item: { kind: 'folder', id: parent } });
  };
}

const SYSTEM_ONLY: FieldAccess = () => false;

export function driveFields(runtime: DriveRuntime, kind: DriveItemKind): Field[] {
  const access = shareAccess(runtime, kind);

  return [
    {
      name: 'share',
      type: 'ui',
      label: 'Share',
      admin: {
        position: 'sidebar',
        disabled: { column: true, filter: true, groupBy: true, bulkEdit: true },
        components: {
          Field: { path: '@frogbotai/plugin-drive/client#ShareField', clientProps: { kind } },
        },
      },
    },
    {
      name: 'owner',
      type: 'relationship',
      relationTo: runtime.usersSlug,
      index: true,
      access: { create: SYSTEM_ONLY, update: SYSTEM_ONLY },
      admin: { readOnly: true, components: { Field: '@frogbotai/ui/admin#NullField' } },
      hooks: { beforeChange: [refuseUneditableParent(runtime)] },
    },
    {
      name: 'viewers',
      type: 'relationship',
      relationTo: runtime.usersSlug,
      hasMany: true,
      index: true,
      access: { create: access, update: access },
      admin: { disabled: true },
    },
    {
      name: 'editors',
      type: 'relationship',
      relationTo: runtime.usersSlug,
      hasMany: true,
      index: true,
      access: { create: access, update: access },
      admin: { disabled: true },
    },
    {
      name: 'everyone',
      type: 'select',
      options: ['view', 'edit'],
      index: true,
      access: { create: access, update: access },
      admin: { disabled: true },
    },
    {
      name: 'driveStamped',
      type: 'checkbox',
      index: true,
      access: { create: SYSTEM_ONLY, update: SYSTEM_ONLY },
      admin: { hidden: true },
    },
  ];
}

function refuseUneditableParent(runtime: DriveRuntime): FieldHook {
  return async ({ data, operation, overrideAccess, req, value }) => {
    if (operation === 'create' && !overrideAccess && !(await canFileInto(runtime, req, data))) {
      throw new Forbidden(req.t);
    }

    return value;
  };
}

function fileFields(): Field[] {
  return [
    { name: 'name', type: 'text', index: true, admin: { position: 'sidebar' } },
    { name: 'sha256', type: 'text', index: true, admin: { readOnly: true, hidden: true } },
    { name: 'text', type: 'textarea', admin: { hidden: true, readOnly: true } },
  ];
}

function nameOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function sharingKey(
  runtime: DriveRuntime,
  doc: Record<string, unknown> | undefined,
  withParent = true,
): string {
  const { viewers, editors, everyone } = sharingOf(doc ?? {});
  const sorted = (ids: unknown[]) => ids.map(String).sort();

  return JSON.stringify([
    sorted(viewers),
    sorted(editors),
    everyone,
    withParent ? String(parentOf(runtime, doc ?? {}) ?? '') : '',
  ]);
}

async function syncVersions(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  doc: DriveItemDoc,
): Promise<void> {
  const sharing = {
    ...sharingOf(doc),
    [runtime.folderField]: parentOf(runtime, doc) ?? null,
  };

  const current = sharingKey(runtime, doc);

  await patchVersions(req, runtime.filesSlug, doc.id, (version) =>
    sharingKey(runtime, version) === current ? undefined : sharing,
  );
}

function ownerOf(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  operation: string,
  data: Record<string, unknown>,
  original: DriveItemDoc | undefined,
): unknown {
  if (operation !== 'create') return original?.owner ?? null;

  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  if (!user || user.id === undefined) return data.owner ?? null;

  return (user.collection ?? runtime.usersSlug) === runtime.usersSlug ? user.id : null;
}

async function refuseFolderWithContents(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: DocID,
): Promise<void> {
  if (req.context[PURGE_CONTEXT_KEY] === true) return;

  for (const kind of activeKinds(runtime)) {
    const { totalDocs } = await req.frogbot.count({
      collection: collectionOf(runtime, kind),
      where: { [runtime.folderField]: { equals: folder } },
      trash: true,
      overrideAccess: true,
      req,
    });

    if (totalDocs > 0) {
      throw driveError('drive.forbidden', 'Delete a folder that has contents through Drive.');
    }
  }
}

async function refuseCycle(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: DocID,
  target: DocID,
): Promise<void> {
  const above = await ancestors(runtime, req, target);

  if (above.some(({ id }) => String(id) === String(folder))) {
    throw new ValidationError({
      collection: runtime.foldersSlug,
      errors: [{ path: runtime.folderField, message: "A folder can't move into itself." }],
    });
  }
}

function assertFree(slug: string, fields: Field[], names: string[]): void {
  for (const name of names) {
    if (fields.some((field) => 'name' in field && field.name === name)) {
      throw new Error(`[plugin-drive] Field '${name}' in '${slug}' is reserved for Drive.`);
    }
  }
}

export function numericParent<T extends Record<string, unknown> | undefined>(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  data: T,
): T {
  const raw = data?.[runtime.folderField];

  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return data;

  const idField = req.frogbot.collections[runtime.foldersSlug]?.config.flattenedFields.find(
    (field) => field.name === 'id',
  );

  const idType = idField
    ? idField.type === 'number'
      ? 'number'
      : 'text'
    : req.frogbot.db.defaultIDType;

  if (idType !== 'number') return data;

  const id = Number(raw);

  return Number.isSafeInteger(id) ? { ...data, [runtime.folderField]: id } : data;
}

/**
 * Leaves each file's stored text out of the records a REST response sends. The REST handlers call an
 * operation without `overrideAccess`, which the Local API always sets, so server code keeps the text.
 */
export function withoutTextInResponses(
  filesSlug: string,
  collection: CollectionConfig,
): CollectionConfig {
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      beforeOperation: [
        ...(collection.hooks?.beforeOperation ?? []),
        ({ args, overrideAccess, req }) => {
          if (req.payloadAPI !== 'REST' || overrideAccess !== undefined) return args;

          const { populate } = args as { populate?: Record<string, unknown> };

          return { ...args, populate: { [filesSlug]: { text: false }, ...populate } };
        },
      ],
    },
  };
}

/** Adds Drive's fields, access and hooks to the files or folders collection. */
export function withDrive(
  runtime: DriveRuntime,
  collection: CollectionConfig,
  kind: DriveItemKind,
): CollectionConfig {
  assertFree(collection.slug, collection.fields, [
    ...RESERVED,
    ...(kind === 'file' ? FILE_RESERVED : []),
  ]);

  const hooks = collection.hooks ?? {};

  return {
    ...collection,
    ...(kind === 'file' && runtime.hideFilesCollection
      ? { admin: { ...collection.admin, group: false as const } }
      : {}),
    trash: true,
    ...(kind === 'file' ? { versions: collection.versions ?? true } : {}),
    access: { ...collection.access, ...driveAccess(runtime, collection.access) },
    fields: [
      ...collection.fields,
      ...(kind === 'file' ? fileFields() : []),
      ...driveFields(runtime, kind),
    ],
    hooks: {
      ...hooks,
      ...(kind === 'folder'
        ? {
            beforeDelete: [
              async ({ id, req }) => refuseFolderWithContents(runtime, req, id),
              ...(hooks.beforeDelete ?? []),
            ],
          }
        : {
            beforeOperation: [
              ...(hooks.beforeOperation ?? []),
              ({ args, operation, req }) => {
                if (
                  operation === 'restoreVersion' &&
                  !(args as { overrideAccess?: boolean }).overrideAccess &&
                  req.context[RESTORE_CONTEXT_KEY] !== true
                ) {
                  throw driveError('drive.forbidden', 'Restore a file version through Drive.');
                }

                return args;
              },
              ({ args }) => {
                const { deletedAt, ...rest } =
                  (args as { select?: Record<string, unknown> }).select ?? {};

                return rest.text === false && deletedAt === true ? { ...args, select: rest } : args;
              },
            ],
          }),
      beforeValidate: [
        ...(hooks.beforeValidate ?? []),
        ({ data, req }) => numericParent(runtime, req, data),
      ],
      beforeChange: [
        ...(hooks.beforeChange ?? []),
        async ({ data: incoming, originalDoc, operation, req }) => {
          const source = originalDoc as DriveItemDoc | undefined;
          const original = operation === 'update' ? source : undefined;
          const data =
            original && req.context.isRestoringVersion === true
              ? {
                  ...incoming,
                  ...sharingOf(original),
                  [runtime.folderField]: original[runtime.folderField] ?? null,
                }
              : incoming;

          const parent =
            runtime.folderField in data
              ? relationId(data[runtime.folderField])
              : parentOf(runtime, original ?? {});

          if (kind === 'folder' && original && parent !== undefined) {
            await refuseCycle(runtime, req, original.id, parent);
          }

          const owner = ownerOf(runtime, req, operation, data, original);
          const next: Record<string, unknown> = {
            ...data,
            owner: relationId(owner) ?? null,
            driveStamped: original ? original.driveStamped === true : true,
          };

          if (kind === 'file') {
            const restoring = original !== undefined && req.context.isRestoringVersion === true;

            next.sha256 = req.file
              ? await hashUpload(req.file)
              : restoring
                ? (data.sha256 ?? null)
                : (source?.sha256 ?? null);

            next.text = restoring ? (data.text ?? null) : (source?.text ?? null);

            next.name = restoring
              ? (original.name ?? data.filename)
              : (nameOf(data.name) ?? nameOf(original?.name) ?? nameOf(data.filename) ?? null);
          }

          return next;
        },
      ],
      afterRead: [
        ...(hooks.afterRead ?? []),
        ({ doc }) => trimPeople(runtime, doc as Record<string, unknown>),
      ],
      afterChange: [
        ...(hooks.afterChange ?? []),
        async ({ doc, previousDoc, operation, req }) => {
          const item = doc as DriveItemDoc;
          const changed = (withParent: boolean) =>
            operation === 'update' &&
            sharingKey(runtime, item, withParent) !==
              sharingKey(runtime, previousDoc as DriveItemDoc, withParent);

          if (kind === 'folder') {
            if (operation === 'create' || changed(true)) forgetVisible(req);

            return doc;
          }

          if (changed(true)) await syncVersions(runtime, req, item);

          const sha = item.sha256 as string | undefined;
          const before = (previousDoc as DriveItemDoc | undefined)?.sha256;

          if (!sha || (operation === 'update' && sha === before)) return doc;

          await req.frogbot.jobs.queue({
            task: TEXT_TASK,
            queue: FROGBOT_QUEUE,
            input: { id: item.id },
            overrideAccess: true,
            req,
          });

          return withDuplicate(runtime, req, item, sha);
        },
      ],
    },
  };
}

async function withDuplicate(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  doc: DriveItemDoc,
  sha256: string,
): Promise<DriveItemDoc> {
  if (!req.user) return doc;

  const { docs } = await req.frogbot.find({
    collection: runtime.filesSlug,
    where: { and: [{ sha256: { equals: sha256 } }, { id: { not_equals: doc.id } }] },
    select: { filename: true },
    sort: 'createdAt',
    limit: 1,
    depth: 0,
    overrideAccess: false,
    req,
  });

  const [match] = docs as { id: DocID; filename?: string }[];

  return match ? { ...doc, duplicateOf: { id: match.id, filename: match.filename ?? '' } } : doc;
}
