import type { Access, AccessArgs, DocID, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import {
  collectionOf,
  type DriveRuntime,
  PENDING_SLUG,
  relationId,
  requestSubjects,
} from './runtime.js';
import type { DriveItem } from './types.js';

type AccessResult = boolean | Where;

const PENDING_CONTEXT_KEY = 'drivePendingFolders';

type PendingFolder = { token: string; readers: string[]; editors: string[] };

const signedIn: Access = ({ req }) => Boolean(req.user);

/** Both rules must allow: `false` wins, `true` defers to the other, and two filters are ANDed. */
export function both(a: AccessResult, b: AccessResult): AccessResult {
  if (a === false || b === false) return false;

  if (a === true) return b;

  if (b === true) return a;

  return { and: [a, b] };
}

async function pendingFolders(req: FrogBotRequest): Promise<PendingFolder[]> {
  const cached = req.context[PENDING_CONTEXT_KEY] as PendingFolder[] | undefined;

  if (cached) return cached;

  const { docs } = await req.frogbot.find({
    collection: PENDING_SLUG,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });

  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  const pending = (docs as { token?: unknown; readers?: unknown; editors?: unknown }[]).map(
    ({ token, readers, editors }) => ({
      token: String(token),
      readers: list(readers),
      editors: list(editors),
    }),
  );

  req.context[PENDING_CONTEXT_KEY] = pending;

  return pending;
}

/** Forget the cached pending recomputes, after this request started or finished one. */
export function forgetPending(req: FrogBotRequest): void {
  delete req.context[PENDING_CONTEXT_KEY];
}

/**
 * The filter for items the request's user is in `list` of. Inside a subtree a job is still
 * recomputing, each list is gated by the changed folder's new list of the same name, so a person
 * who lost view or edit there loses it at once.
 */
export async function listedFor(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  list: 'readers' | 'editors',
): Promise<AccessResult> {
  const subjects = await requestSubjects(runtime, req);

  if (subjects.length === 0) return false;

  const listed: Where = { [list]: { in: subjects } };
  const pending = await pendingFolders(req);

  if (pending.length === 0) return listed;

  const visible = pending
    .filter((row) => row[list].some((subject) => subjects.includes(subject)))
    .map(({ token }) => token);

  const settled: Where = { drivePending: { exists: false } };

  return {
    and: [listed, visible.length ? { or: [settled, { drivePending: { in: visible } }] } : settled],
  };
}

function ownedBy(runtime: DriveRuntime, req: FrogBotRequest): AccessResult {
  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  if (!user || user.id === undefined) return false;

  if ((user.collection ?? runtime.usersSlug) !== runtime.usersSlug) return false;

  return { owner: { equals: user.id } };
}

/** Joins the app's own access with Drive's rule on every operation of a file or folder collection. */
export function driveAccess(
  runtime: DriveRuntime,
  app: Partial<Record<'create' | 'read' | 'update' | 'delete', Access>> | undefined,
): Record<'create' | 'read' | 'update' | 'delete', Access> {
  const appRule = (operation: 'create' | 'read' | 'update' | 'delete', args: AccessArgs) =>
    (app?.[operation] ?? signedIn)(args);

  return {
    read: async (args) =>
      both(await appRule('read', args), await listedFor(runtime, args.req, 'readers')),
    update: async (args) => {
      const data = args.data as Record<string, unknown> | undefined;
      const target = data?.[runtime.folderField];

      if (target !== undefined && target !== null) {
        const parent = relationId(target);

        if (parent === undefined || !(await canEditFolder(runtime, args.req, parent))) return false;
      }

      return both(await appRule('update', args), await listedFor(runtime, args.req, 'editors'));
    },
    delete: async (args) => both(await appRule('delete', args), ownedBy(runtime, args.req)),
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

/** Whether the request's user is in an item's `list`, pending recomputes included. */
export async function isListed(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
  list: 'readers' | 'editors',
  { trash = false }: { trash?: boolean } = {},
): Promise<boolean> {
  const listed = await listedFor(runtime, req, list);

  if (listed === false) return false;

  const { totalDocs } = await req.frogbot.count({
    collection: collectionOf(runtime, item.kind),
    where:
      listed === true
        ? { id: { equals: item.id } }
        : { and: [listed, { id: { equals: item.id } }] },
    trash,
    overrideAccess: true,
    req,
  });

  return totalDocs === 1;
}

/** Whether the request's user is an editor of an item, pending recomputes included. */
export function isEditor(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
  options: { trash?: boolean } = {},
): Promise<boolean> {
  return isListed(runtime, req, item, 'editors', options);
}

/** Whether the request's user may put things into a folder that isn't in the trash. */
export async function canEditFolder(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: string | number,
): Promise<boolean> {
  return isEditor(runtime, req, { kind: 'folder', id: folder });
}
