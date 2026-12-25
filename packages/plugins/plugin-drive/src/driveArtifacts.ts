import type {
  Access,
  AccessArgs,
  AnyArtifactKind,
  CollectionBeforeDeleteHook,
  CollectionConfig,
  DocID,
  FrogBotConfig,
  FrogBotRequest,
} from 'frogbot';
import { createFolderField } from 'frogbot';
import { ARTIFACT_DETACH_CHAT_CONTEXT_KEY } from 'frogbot/internal';
import type { Where } from 'payload';

import { allowFolderUpdate, canEditFolder, driveFilter, ownedBy } from './access.js';
import { driveFields, numericParent } from './collections.js';
import {
  type DriveItemDoc,
  type DriveRuntime,
  driveUser,
  relationId,
  trimPeople,
} from './runtime.js';

type AccessResult = boolean | Where;

function either(a: AccessResult, b: AccessResult): AccessResult {
  if (a === true || b === true) return true;

  if (a === false) return b;

  if (b === false) return a;

  return { or: [a, b] };
}

async function chatOwner(
  req: FrogBotRequest,
  chatsSlug: string,
  chat: unknown,
): Promise<DocID | undefined> {
  const id = relationId(chat);

  if (id === undefined) return undefined;

  const source = await req.frogbot.findByID({
    collection: chatsSlug,
    id,
    select: { user: true },
    depth: 0,
    trash: true,
    disableErrors: true,
    overrideAccess: true,
    req,
  });

  return relationId(source?.user);
}

function driveArtifactAccess(
  runtime: DriveRuntime,
  base: CollectionConfig['access'],
): Record<'create' | 'read' | 'update' | 'delete', Access> {
  const baseRule = (op: 'create' | 'read' | 'update' | 'delete', args: AccessArgs) =>
    base?.[op] ? base[op](args) : false;

  return {
    read: async (args) =>
      either(
        await baseRule('read', args),
        await driveFilter(runtime, args.req, 'view', 'artifact'),
      ),
    create: async (args) => {
      const data = args.data as Record<string, unknown> | undefined;
      const rawParent = data?.[runtime.folderField];
      const parent = relationId(rawParent);

      if (rawParent != null && parent === undefined) return false;

      if (parent !== undefined && !(await canEditFolder(runtime, args.req, parent))) {
        return false;
      }

      if (data?.chat !== undefined && data.chat !== null) {
        return baseRule('create', args);
      }

      return Boolean(driveUser(runtime, args.req));
    },
    update: async (args) => {
      const driveEdit = await driveFilter(runtime, args.req, 'edit', 'artifact');
      const allowed =
        args.id === undefined ? driveEdit : either(await baseRule('update', args), driveEdit);

      return allowFolderUpdate(runtime, args, allowed);
    },
    delete: async (args) => {
      const driveDelete = await ownedBy(runtime, args.req, 'artifact');

      if (args.id === undefined) return driveDelete;

      return either(await baseRule('delete', args), driveDelete);
    },
  };
}

function artifactCollection(
  runtime: DriveRuntime,
  collection: CollectionConfig,
  kinds: readonly AnyArtifactKind[],
  chatsSlug: string,
): CollectionConfig {
  runtime.artifactsSlug = collection.slug;
  runtime.artifactKinds = kinds;

  const hooks = collection.hooks ?? {};
  const access = driveArtifactAccess(runtime, collection.access);

  runtime.access.artifact = access;

  return {
    ...collection,
    trash: true,
    access: { ...collection.access, ...access },
    fields: [
      ...collection.fields,
      createFolderField({ relationTo: runtime.foldersSlug }),
      ...driveFields(runtime, 'artifact'),
    ],
    hooks: {
      ...hooks,
      beforeValidate: [
        ...(hooks.beforeValidate ?? []),
        ({ data, req }) => numericParent(runtime, req, data),
      ],
      beforeChange: [
        ...(hooks.beforeChange ?? []),
        async ({ data, operation, originalDoc, req }) => {
          const original =
            operation === 'update' ? (originalDoc as DriveItemDoc | undefined) : undefined;

          const owner =
            operation === 'create'
              ? (driveUser(runtime, req) ?? relationId(data.owner))
              : (relationId(original?.owner) ?? (await chatOwner(req, chatsSlug, original?.chat)));

          return {
            ...data,
            owner: owner ?? null,
          };
        },
      ],
      afterRead: [
        ...(hooks.afterRead ?? []),
        async ({ doc, req }) => {
          const item = trimPeople(runtime, doc as Record<string, unknown>);

          if ('owner' in item && item.owner == null && item.chat != null) {
            return { ...item, owner: (await chatOwner(req, chatsSlug, item.chat)) ?? null };
          }

          return item;
        },
      ],
    },
  };
}

function detachDriveArtifacts(runtime: DriveRuntime): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    if (!runtime.artifactsSlug) return;

    const { docs } = await req.frogbot.find({
      collection: runtime.artifactsSlug,
      where: {
        and: [
          { chat: { equals: id } },
          {
            or: [
              { [runtime.folderField]: { exists: true } },
              { owner: { exists: true } },
              { 'chat.user': { exists: true } },
              { viewers: { exists: true } },
              { editors: { exists: true } },
              { everyone: { exists: true } },
            ],
          },
        ],
      },
      select: { id: true },
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
      req,
    });

    if (docs.length === 0) return;

    req.context[ARTIFACT_DETACH_CHAT_CONTEXT_KEY] = true;

    try {
      for (const doc of docs) {
        await req.frogbot.update({
          collection: runtime.artifactsSlug,
          id: (doc as { id: DocID }).id,
          data: { chat: null },
          depth: 0,
          trash: true,
          overrideAccess: true,
          req,
        });
      }
    } finally {
      delete req.context[ARTIFACT_DETACH_CHAT_CONTEXT_KEY];
    }
  };
}

/** Adds Drive ownership, folders and sharing only when the app has registered artifact kinds. */
export function withDriveArtifacts(config: FrogBotConfig, runtime: DriveRuntime): FrogBotConfig {
  return {
    ...config,
    _chatArtifacts: [
      ...(config._chatArtifacts ?? []),
      {
        collection: (collection, { kinds, chatsSlug }) =>
          artifactCollection(runtime, collection, kinds, chatsSlug),
        beforeChatDelete: detachDriveArtifacts(runtime),
      },
    ],
  };
}
