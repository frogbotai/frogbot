import type {
  CollectionConfig,
  DocID,
  Field,
  FieldAccess,
  FieldHook,
  FrogBotRequest,
} from 'frogbot';
import { FROGBOT_QUEUE, hashUpload } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { Forbidden, ValidationError } from 'payload';

import { canEditFolder, driveAccess } from './access.js';
import { driveError } from './errors.js';
import { recomputeBelow, syncVersions } from './recompute.js';
import {
  type DriveItemDoc,
  type DriveLists,
  type DriveRuntime,
  itemLists,
  loadItem,
  parentLists,
  parentOf,
  PENDING_SLUG,
  relationId,
  sameList,
  TEXT_TASK,
  trimPeople,
} from './runtime.js';
import type { DriveGrant, DriveItemKind } from './types.js';

const CHANGED_CONTEXT_KEY = 'driveChangedFolders';

const CHANGED_FILES_CONTEXT_KEY = 'driveChangedFiles';

type FileAccess = DriveLists & { drivePending: string | null };

/** Set by Drive's own purge and restore, the only paths allowed past these guards. */
export const PURGE_CONTEXT_KEY = 'drivePurge';

export const RESTORE_CONTEXT_KEY = 'driveRestore';

const RESERVED = ['owner', 'grants', 'readers', 'editors', 'drivePending'];

const FILE_RESERVED = ['name', 'sha256', 'text'];

function shareAccess(runtime: DriveRuntime, kind: DriveItemKind): FieldAccess {
  return async ({ req, id, data }) => {
    if (!runtime.canShare) return true;

    if (id !== undefined) return runtime.canShare({ req, item: { kind, id } });

    const parent = relationId(data?.[runtime.folderField]);

    return parent === undefined
      ? false
      : runtime.canShare({ req, item: { kind: 'folder', id: parent } });
  };
}

const ACCESS_FILTER = { frogbot: { accessFilter: true } };

const SYSTEM_ONLY: FieldAccess = () => false;

function driveFields(runtime: DriveRuntime, kind: DriveItemKind): Field[] {
  const access = shareAccess(runtime, kind);

  return [
    {
      name: 'owner',
      type: 'relationship',
      relationTo: runtime.usersSlug,
      index: true,
      access: { create: SYSTEM_ONLY, update: SYSTEM_ONLY },
      admin: { readOnly: true, position: 'sidebar' },
      hooks: { beforeChange: [refuseUneditableParent(runtime)] },
    },
    {
      name: 'grants',
      type: 'array',
      access: { create: access, update: access },
      admin: { position: 'sidebar' },
      fields: [
        {
          name: 'to',
          type: 'select',
          required: true,
          defaultValue: 'user',
          options: ['user', 'role', 'everyone'],
        },
        {
          name: 'user',
          type: 'relationship',
          relationTo: runtime.usersSlug,
          admin: { condition: (_, sibling) => sibling?.to === 'user' },
        },
        {
          name: 'role',
          type: 'text',
          admin: { condition: (_, sibling) => sibling?.to === 'role' },
        },
        {
          name: 'level',
          type: 'select',
          required: true,
          defaultValue: 'view',
          options: ['view', 'edit'],
        },
      ],
    },
    {
      name: 'readers',
      type: 'text',
      hasMany: true,
      hidden: true,
      index: true,
      custom: ACCESS_FILTER,
    },
    {
      name: 'editors',
      type: 'text',
      hasMany: true,
      hidden: true,
      index: true,
      custom: ACCESS_FILTER,
    },
    { name: 'drivePending', type: 'text', hidden: true, index: true, custom: ACCESS_FILTER },
  ];
}

function refuseUneditableParent(runtime: DriveRuntime): FieldHook {
  return async ({ data, operation, overrideAccess, req, value }) => {
    if (operation !== 'create' || overrideAccess) return value;

    const raw = data?.[runtime.folderField];
    const parent = relationId(raw);

    if (raw != null && parent === undefined) throw new Forbidden(req.t);

    if (parent !== undefined && !(await canEditFolder(runtime, req, parent))) {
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

function changedFolders(req: FrogBotRequest): Set<string> {
  return ((req.context[CHANGED_CONTEXT_KEY] as Set<string> | undefined) ??= new Set());
}

function changedFiles(req: FrogBotRequest): Map<string, FileAccess> {
  return ((req.context[CHANGED_FILES_CONTEXT_KEY] as Map<string, FileAccess> | undefined) ??=
    new Map());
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

  for (const slug of [runtime.foldersSlug, runtime.filesSlug]) {
    const { totalDocs } = await req.frogbot.count({
      collection: slug,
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
  const seen = new Set<string>();
  let current: DocID | undefined = target;

  while (current !== undefined && !seen.has(String(current))) {
    if (String(current) === String(folder)) {
      throw new ValidationError({
        collection: runtime.foldersSlug,
        errors: [{ path: runtime.folderField, message: "A folder can't move into itself." }],
      });
    }

    seen.add(String(current));

    const doc = await loadItem(runtime, req, { kind: 'folder', id: current });

    current = doc ? parentOf(runtime, doc) : undefined;
  }
}

function assertFree(slug: string, fields: Field[], names: string[]): void {
  for (const name of names) {
    if (fields.some((field) => 'name' in field && field.name === name)) {
      throw new Error(`[plugin-drive] Field '${name}' in '${slug}' is reserved for Drive.`);
    }
  }
}

function numericParent<T extends Record<string, unknown> | undefined>(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  data: T,
): T {
  const raw = data?.[runtime.folderField];

  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return data;

  const { payload } = toPayloadRequest(req);
  const idType = payload.collections[runtime.foldersSlug]?.customIDType ?? payload.db.defaultIDType;

  if (idType !== 'number') return data;

  const id = Number(raw);

  return Number.isSafeInteger(id) ? { ...data, [runtime.folderField]: id } : data;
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
  const access = driveAccess(runtime, collection.access);

  runtime.access[kind] = access;

  return {
    ...collection,
    trash: true,
    ...(kind === 'file' ? { versions: collection.versions ?? true } : {}),
    access: { ...collection.access, ...access },
    fields: [
      ...collection.fields,
      ...driveFields(runtime, kind),
      ...(kind === 'file' ? fileFields() : []),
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
                  grants: original.grants ?? [],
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
          const parentList = await parentLists(runtime, req, parent);
          const lists = itemLists({
            owner,
            grants: (data.grants ?? original?.grants) as DriveGrant[] | undefined,
            parent: parentList,
          });

          if (
            kind === 'folder' &&
            original &&
            !(
              sameList(original.readers, lists.readers) && sameList(original.editors, lists.editors)
            )
          ) {
            changedFolders(req).add(String(original.id));
          }

          const next: Record<string, unknown> = {
            ...data,
            owner: relationId(owner) ?? null,
            ...lists,
            drivePending: parentList?.pending ?? null,
          };

          if (
            kind === 'file' &&
            original &&
            !(
              sameList(original.readers, lists.readers) &&
              sameList(original.editors, lists.editors) &&
              (original.drivePending ?? null) === next.drivePending
            )
          ) {
            changedFiles(req).set(String(original.id), {
              ...lists,
              drivePending: (next.drivePending as string | null) ?? null,
            });
          }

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

          if (kind === 'folder') {
            if (changedFolders(req).delete(String(item.id))) {
              await recomputeBelow(runtime, req, item.id);
            }

            return doc;
          }

          const access = changedFiles(req).get(String(item.id));

          if (access) {
            changedFiles(req).delete(String(item.id));
            await syncVersions(runtime, req, item.id, access);
          }

          const sha = item.sha256 as string | undefined;
          const before = (previousDoc as DriveItemDoc | undefined)?.sha256;

          if (!sha || (operation === 'update' && sha === before)) return doc;

          await req.frogbot.jobs.queue({
            task: TEXT_TASK,
            queue: FROGBOT_QUEUE,
            input: { id: item.id },
            overrideAccess: true,
            req: toPayloadRequest(req),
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

/** The hidden collection that lists folders whose subtree a job is still recomputing. */
export function pendingCollection(): CollectionConfig {
  return {
    slug: PENDING_SLUG,
    admin: { hidden: true },
    access: { create: () => false, read: () => false, update: () => false, delete: () => false },
    custom: { frogbot: { internal: true } },
    graphQL: false,
    fields: [
      { name: 'folder', type: 'text', required: true, index: true },
      { name: 'token', type: 'text', required: true, index: true },
      { name: 'readers', type: 'text', hasMany: true },
      { name: 'editors', type: 'text', hasMany: true },
    ],
  };
}
