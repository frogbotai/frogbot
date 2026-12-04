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
import { recomputeBelow } from './recompute.js';
import {
  type DriveItemDoc,
  type DriveRuntime,
  itemLists,
  loadItem,
  parentLists,
  parentOf,
  PENDING_SLUG,
  relationId,
  sameList,
  TEXT_TASK,
} from './runtime.js';
import type { DriveGrant, DriveItemKind } from './types.js';

const CHANGED_CONTEXT_KEY = 'driveChangedFolders';

const RESERVED = ['owner', 'grants', 'readers', 'editors', 'drivePending'];

const FILE_RESERVED = ['sha256', 'text'];

function shareAccess(runtime: DriveRuntime, kind: DriveItemKind): FieldAccess {
  return async ({ req, id }) => {
    if (!runtime.canShare) return true;

    return id === undefined ? true : runtime.canShare({ req, item: { kind, id } });
  };
}

function driveFields(runtime: DriveRuntime, kind: DriveItemKind): Field[] {
  const access = shareAccess(runtime, kind);

  return [
    {
      name: 'owner',
      type: 'relationship',
      relationTo: runtime.usersSlug,
      index: true,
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
    { name: 'readers', type: 'text', hasMany: true, hidden: true, index: true },
    { name: 'editors', type: 'text', hasMany: true, hidden: true, index: true },
    { name: 'drivePending', type: 'text', hidden: true, index: true },
  ];
}

function refuseUneditableParent(runtime: DriveRuntime): FieldHook {
  return async ({ data, operation, overrideAccess, req, value }) => {
    if (operation !== 'create' || overrideAccess) return value;

    const parent = relationId(data?.[runtime.folderField]);

    if (parent !== undefined && !(await canEditFolder(runtime, req, parent))) {
      throw new Forbidden(req.t);
    }

    return value;
  };
}

function fileFields(): Field[] {
  return [
    { name: 'sha256', type: 'text', index: true, admin: { readOnly: true, hidden: true } },
    { name: 'text', type: 'textarea', admin: { hidden: true, readOnly: true } },
  ];
}

function changedFolders(req: FrogBotRequest): Set<string> {
  return ((req.context[CHANGED_CONTEXT_KEY] as Set<string> | undefined) ??= new Set());
}

function ownerOf(
  req: FrogBotRequest,
  operation: string,
  data: Record<string, unknown>,
  original: DriveItemDoc | undefined,
): unknown {
  const user = req.user as { id?: DocID } | null | undefined;

  if (operation === 'create') return user?.id ?? data.owner;

  return original?.owner ?? data.owner ?? user?.id;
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
      beforeChange: [
        ...(hooks.beforeChange ?? []),
        async ({ data: incoming, originalDoc, operation, req }) => {
          const original = originalDoc as DriveItemDoc | undefined;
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

          const owner = ownerOf(req, operation, data, original);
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

          if (kind === 'file' && req.file) next.sha256 = await hashUpload(req.file);

          return next;
        },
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
      { name: 'readers', type: 'text', hasMany: true },
    ],
  };
}
