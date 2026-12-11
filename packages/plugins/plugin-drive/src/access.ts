import type { Access, AccessArgs, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import {
  chunks,
  collectionOf,
  type DriveRuntime,
  driveUser,
  loadItem,
  parentOf,
  relationId,
} from './runtime.js';
import type { DriveItem, DriveItemKind, DriveLevel } from './types.js';
import { hasAccessToAll, visibleFolders } from './visible.js';

type AccessResult = boolean | Where;

const signedIn: Access = ({ req }) => Boolean(req.user);

/** Both rules must allow: `false` wins, `true` defers to the other, and two filters are ANDed. */
export function both(a: AccessResult, b: AccessResult): AccessResult {
  if (a === false || b === false) return false;

  if (a === true) return b;

  if (b === true) return a;

  return { and: [a, b] };
}

/**
 * Drive's filter for the items the request's user can `level`: their own, those shared with them
 * or with everyone signed in at that level, and everything inside a folder they can `level`.
 */
export async function driveFilter(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  level: DriveLevel,
): Promise<AccessResult> {
  if (!req.user) return false;

  if (await hasAccessToAll(runtime, req)) return true;

  const me = driveUser(runtime, req);
  const visible = await visibleFolders(runtime, req);
  const or: Where[] = [
    { everyone: level === 'edit' ? { equals: 'edit' } : { in: ['view', 'edit'] } },
  ];

  if (me !== undefined) {
    or.push({ owner: { equals: me } }, { editors: { in: [me] } });

    if (level === 'view') or.push({ viewers: { in: [me] } });
  }

  for (const part of chunks(level === 'edit' ? visible.edit : visible.read)) {
    or.push({ [runtime.folderField]: { in: part } });
  }

  return { or };
}

async function ownedBy(runtime: DriveRuntime, req: FrogBotRequest): Promise<AccessResult> {
  if (await hasAccessToAll(runtime, req)) return true;

  const me = driveUser(runtime, req);

  return me === undefined ? false : { owner: { equals: me } };
}

/** Joins the app's own access with Drive's rule on every operation of a file or folder collection. */
export function driveAccess(
  runtime: DriveRuntime,
  app: Partial<Record<'create' | 'read' | 'update' | 'delete', Access>> | undefined,
  kind: DriveItemKind,
): Record<'create' | 'read' | 'update' | 'delete', Access> {
  const appRule = (operation: 'create' | 'read' | 'update' | 'delete', args: AccessArgs) =>
    (app?.[operation] ?? signedIn)(args);

  return {
    read: async (args) =>
      both(await appRule('read', args), await driveFilter(runtime, args.req, 'view')),
    update: async (args) => {
      const data = args.data as Record<string, unknown> | undefined;
      const target = data?.[runtime.folderField];

      if (target !== undefined && target !== null) {
        const parent = relationId(target);

        if (parent === undefined) return false;

        const current =
          args.id === undefined
            ? undefined
            : await loadItem(runtime, args.req, { kind, id: args.id });

        const moving = !current || String(parentOf(runtime, current)) !== String(parent);

        if (moving && !(await canEditFolder(runtime, args.req, parent))) return false;
      }

      return both(await appRule('update', args), await driveFilter(runtime, args.req, 'edit'));
    },
    delete: async (args) => both(await appRule('delete', args), await ownedBy(runtime, args.req)),
    create: async (args) => {
      const allowed = await appRule('create', args);

      if (allowed === false) return false;

      const raw = (args.data as Record<string, unknown> | undefined)?.[runtime.folderField];
      const parent = relationId(raw);

      if (raw != null && parent === undefined) return false;

      if (parent === undefined) return allowed;

      return (await canEditFolder(runtime, args.req, parent)) ? allowed : false;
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
  const filter = await driveFilter(runtime, req, level);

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

/** Whether the request's user may put things into a folder that isn't in the trash. */
export function canEditFolder(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: string | number,
): Promise<boolean> {
  return canAccess(runtime, req, { kind: 'folder', id: folder }, 'edit');
}
