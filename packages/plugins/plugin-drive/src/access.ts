import type { Access, AccessArgs, FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import {
  type DriveRuntime,
  loadItem,
  PENDING_SLUG,
  relationId,
  requestSubjects,
} from './runtime.js';

type AccessResult = boolean | Where;

const PENDING_CONTEXT_KEY = 'drivePendingFolders';

type PendingFolder = { folder: string; readers: string[] };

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

  const pending = (docs as { folder?: unknown; readers?: unknown }[]).map(
    ({ folder, readers }) => ({
      folder: String(folder),
      readers: Array.isArray(readers) ? readers.map(String) : [],
    }),
  );

  req.context[PENDING_CONTEXT_KEY] = pending;

  return pending;
}

/** Forget the cached pending recomputes, after this request started or finished one. */
export function forgetPending(req: FrogBotRequest): void {
  delete req.context[PENDING_CONTEXT_KEY];
}

async function listedFor(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  list: 'readers' | 'editors',
): Promise<AccessResult> {
  const subjects = requestSubjects(runtime, req);

  if (subjects.length === 0) return false;

  const listed: Where = { [list]: { in: subjects } };
  const pending = await pendingFolders(req);

  if (pending.length === 0) return listed;

  const visible = pending
    .filter(({ readers }) => readers.some((reader) => subjects.includes(reader)))
    .map(({ folder }) => folder);

  const settled: Where = { drivePending: { exists: false } };

  return {
    and: [listed, visible.length ? { or: [settled, { drivePending: { in: visible } }] } : settled],
  };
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
    delete: async (args) =>
      both(await appRule('delete', args), await listedFor(runtime, args.req, 'editors')),
    create: async (args) => {
      const allowed = await appRule('create', args);

      if (allowed === false) return false;

      const parent = relationId(
        (args.data as Record<string, unknown> | undefined)?.[runtime.folderField],
      );

      if (parent === undefined) return allowed;

      return (await canEditFolder(runtime, args.req, parent)) ? allowed : false;
    },
  };
}

/** Whether the request's user may put things into a folder, by its stored `editors`. */
export async function canEditFolder(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: string | number,
): Promise<boolean> {
  const subjects = requestSubjects(runtime, req);
  const doc = await loadItem(runtime, req, { kind: 'folder', id: folder });

  if (!doc || doc.deletedAt) return false;

  return (doc.editors ?? []).some((editor) => subjects.includes(editor));
}
