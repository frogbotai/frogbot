import type { Access, AccessArgs, DocID, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { relationId } from './entry.js';
import {
  chunks,
  collectionOf,
  type DriveItemDoc,
  type DriveRuntime,
  driveUser,
} from './runtime.js';
import type { DriveItem, DriveItemKind, DriveLevel } from './types.js';
import { type DriveTarget, hasAccessToAll, visibleAbove, visibleFolders } from './visible.js';

type AccessResult = boolean | Where;

const signedIn: Access = ({ req }) => Boolean(req.user);

/** Both rules must allow: `false` wins, `true` defers to the other, and two filters are ANDed. */
export function both(a: AccessResult, b: AccessResult): AccessResult {
  if (a === false || b === false) return false;

  if (a === true) return b;

  if (b === true) return a;

  return { and: [a, b] };
}

/** Until a chat artifact gets its own Drive owner, it belongs to the chat's user. */
export function ownerFilter(me: DocID, kind?: DriveItem['kind']): Where {
  const owner = { owner: { equals: me } };

  if (kind !== 'artifact') return owner;

  return { or: [owner, { and: [{ owner: { exists: false } }, { 'chat.user': { equals: me } }] }] };
}

/**
 * Drive's filter for the items the request's user can `level`: their own, those shared with them
 * or with everyone signed in at that level, and everything inside a folder they can `level`. With
 * a `target`, the filter answers for those items only, without listing every folder.
 */
export async function driveFilter(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  level: DriveLevel,
  kind: DriveItemKind,
  target?: DriveTarget,
): Promise<AccessResult> {
  if (!req.user) return false;

  if (await hasAccessToAll(runtime, req)) return true;

  const me = driveUser(runtime, req);
  const visible = target
    ? await visibleAbove(runtime, req, kind, target)
    : await visibleFolders(runtime, req);

  const or: Where[] = [
    { everyone: level === 'edit' ? { equals: 'edit' } : { in: ['view', 'edit'] } },
  ];

  if (me !== undefined) {
    or.push(ownerFilter(me, kind), { editors: { in: [me] } });

    if (level === 'view') or.push({ viewers: { in: [me] } });
  }

  for (const part of chunks(level === 'edit' ? visible.edit : visible.read)) {
    or.push({ [runtime.folderField]: { in: part } });
  }

  return { or };
}

export async function ownedBy(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind?: DriveItem['kind'],
): Promise<AccessResult> {
  if (await hasAccessToAll(runtime, req)) return true;

  const me = driveUser(runtime, req);

  return me === undefined ? false : ownerFilter(me, kind);
}

/** A direct editor can keep the item's existing folder even if they can't file anything there. */
export async function allowFolderUpdate(
  runtime: DriveRuntime,
  args: AccessArgs,
  allowed: AccessResult,
): Promise<AccessResult> {
  const data = args.data as Record<string, unknown> | undefined;
  const target = data?.[runtime.folderField];

  if (target == null || allowed === false) return allowed;

  const parent = relationId(target);

  if (parent === undefined) return false;

  if (await canEditFolder(runtime, args.req, parent)) return allowed;

  return both(allowed, { [runtime.folderField]: { equals: parent } });
}

/**
 * The one item an access rule is asked about, or undefined when it's asked about a list, or about
 * `NaN`, which is what `/api/folders/abc` becomes when ids are numbers.
 */
export function targetOf({ id, data, isReadingStaticFile }: AccessArgs): DriveTarget | undefined {
  if (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) {
    return { id, versions: true };
  }

  const filename = (data as { filename?: unknown } | undefined)?.filename;

  return isReadingStaticFile && typeof filename === 'string' ? { filename } : undefined;
}

/** Joins the app's own access with Drive's rule on every operation of a file or folder collection. */
export function driveAccess(
  runtime: DriveRuntime,
  kind: DriveItemKind,
  app: Partial<Record<'create' | 'read' | 'update' | 'delete', Access>> | undefined,
): Record<'create' | 'read' | 'update' | 'delete', Access> {
  const appRule = (operation: 'create' | 'read' | 'update' | 'delete', args: AccessArgs) =>
    (app?.[operation] ?? signedIn)(args);

  return {
    read: async (args) =>
      both(
        await appRule('read', args),
        await driveFilter(runtime, args.req, 'view', kind, targetOf(args)),
      ),
    update: async (args) => {
      const allowed = both(
        await appRule('update', args),
        await driveFilter(runtime, args.req, 'edit', kind, targetOf(args)),
      );

      return allowFolderUpdate(runtime, args, allowed);
    },
    delete: async (args) => both(await appRule('delete', args), await ownedBy(runtime, args.req)),
    create: async (args) => {
      const allowed = await appRule('create', args);

      if (allowed === false) return false;

      return (await canFileInto(runtime, args.req, args.data)) ? allowed : false;
    },
  };
}

/** Whether Drive's rule lets the request's user `level` an item, trash included when asked. */
export async function canAccess(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
  level: DriveLevel,
  { trash = false }: { trash?: boolean } = {},
): Promise<boolean> {
  const filter = await driveFilter(runtime, req, level, item.kind, { id: item.id });

  if (filter === false) return false;

  const { totalDocs } = await req.frogbot.count({
    collection: collectionOf(runtime, item.kind),
    where:
      filter === true
        ? { id: { equals: item.id } }
        : { and: [filter, { id: { equals: item.id } }] },
    trash,
    overrideAccess: true,
    req,
  });

  return totalDocs === 1;
}

/** Those of `ids` Drive's rule lets the request's user `level`, trash included, with only their folder and `deletedAt`. */
export async function accessibleItems(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind: DriveItemKind,
  ids: DocID[],
  level: DriveLevel,
): Promise<DriveItemDoc[]> {
  const filter = await driveFilter(runtime, req, level, kind, { ids });

  if (filter === false) return [];

  const listed: Where = { id: { in: ids } };
  const { docs } = await req.frogbot.find({
    collection: collectionOf(runtime, kind),
    where: filter === true ? listed : { and: [filter, listed] },
    select: { [runtime.folderField]: true, deletedAt: true },
    depth: 0,
    trash: true,
    pagination: false,
    overrideAccess: true,
    req,
  });

  return docs;
}

/** Whether the request's user may put things into a folder that isn't in the trash. */
export function canEditFolder(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: string | number,
): Promise<boolean> {
  return canAccess(runtime, req, { kind: 'folder', id: folder }, 'edit');
}

/** Whether a new item may go where `data` puts it: at the root, or in a folder the user can edit. */
export async function canFileInto(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  data: Record<string, unknown> | undefined,
): Promise<boolean> {
  const target = data?.[runtime.folderField];

  if (target === null || target === undefined) return true;

  const parent = relationId(target);

  return parent !== undefined && (await canEditFolder(runtime, req, parent));
}
