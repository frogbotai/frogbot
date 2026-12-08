import type { Access, DocID, FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import type { Where } from 'payload';

import { driveError } from './errors.js';
import type { DriveCanShare, DriveGrant, DriveItemKind } from './types.js';

/** What the plugin resolved from the app's config, shared by its hooks, access and endpoints. */
export type DriveRuntime = {
  filesSlug: string;
  foldersSlug: string;
  /** The relationship field that files a file or folder into its parent folder. */
  folderField: string;
  usersSlug: string;
  /** The users collection's title field, kept with the name and email when Drive trims a person it returns. */
  userTitle?: string;
  /** The request user's roles, from plugin-roles' resolver when it's installed; may be async. */
  resolveRoles: (req: FrogBotRequest) => readonly string[] | Promise<readonly string[]>;
  canShare?: DriveCanShare;
  recomputeLimit: number;
  /** Each kind's access as Drive built it: the app's own rule joined with Drive's. */
  access: Partial<Record<DriveItemKind, Record<DriveOperation, Access>>>;
  /** The files collection's first search index, which `drive_search` uses. */
  searchIndex?: string;
};

export type DriveOperation = 'create' | 'read' | 'update' | 'delete';

type AccessResult = boolean | Where;

export const EVERYONE = 'everyone';

export const PENDING_SLUG = 'drive-pending';

export const MARKS_SLUG = 'drive-marks';

export const PURGE_TASK = 'drive-purge';

export const RECOMPUTE_TASK = 'drive-recompute';

export const BACKFILL_TASK = 'drive-backfill';

export const TEXT_TASK = 'drive-text';

/** The access fields every Drive item stores. */
export type DriveLists = { readers: string[]; editors: string[] };

/** A parent folder's lists, and the recompute its subtree is still waiting for, if any. */
export type DriveParent = DriveLists & { pending?: string };

export type DriveItemDoc = {
  id: DocID;
  owner?: unknown;
  grants?: DriveGrant[] | null;
  readers?: string[] | null;
  editors?: string[] | null;
  drivePending?: string | null;
  deletedAt?: string | null;
  [field: string]: unknown;
};

export function relationId(value: unknown): DocID | undefined {
  if (typeof value === 'object' && value !== null && 'id' in value) {
    return relationId(value.id);
  }

  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

export function collectionOf(runtime: DriveRuntime, kind: DriveItemKind): string {
  return kind === 'folder' ? runtime.foldersSlug : runtime.filesSlug;
}

export function parentOf(runtime: DriveRuntime, doc: Record<string, unknown>): DocID | undefined {
  return relationId(doc[runtime.folderField]);
}

/** Everything the request's user is known as in `readers` and `editors`. Empty when signed out. */
export async function requestSubjects(
  runtime: DriveRuntime,
  req: FrogBotRequest,
): Promise<string[]> {
  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  if (!user || user.id === undefined) return [];

  const subjects = [EVERYONE, ...(await runtime.resolveRoles(req)).map((role) => `role:${role}`)];

  if (user.collection === undefined || user.collection === runtime.usersSlug) {
    subjects.unshift(`user:${user.id}`);
  }

  return subjects;
}

function grantSubject(grant: DriveGrant): string | undefined {
  if (grant.to === 'everyone') return EVERYONE;

  if (grant.to === 'role') return grant.role ? `role:${grant.role}` : undefined;

  const user = relationId(grant.user);

  return user === undefined ? undefined : `user:${user}`;
}

/** An item's lists: its owner, its own grants, and everything its parent folder's lists hold. */
export function itemLists({
  owner,
  grants,
  parent,
}: {
  owner: unknown;
  grants: DriveGrant[] | null | undefined;
  parent: DriveLists | undefined;
}): DriveLists {
  const readers = new Set(parent?.readers ?? []);
  const editors = new Set(parent?.editors ?? []);
  const ownerId = relationId(owner);

  if (ownerId !== undefined) {
    readers.add(`user:${ownerId}`);
    editors.add(`user:${ownerId}`);
  }

  for (const grant of grants ?? []) {
    const subject = grantSubject(grant);

    if (!subject) continue;

    readers.add(subject);

    if (grant.level === 'edit') editors.add(subject);
  }

  return { readers: [...readers].sort(), editors: [...editors].sort() };
}

export function sameList(a: readonly string[] | null | undefined, b: readonly string[]): boolean {
  if (!a || a.length !== b.length) return false;

  const sorted = [...a].sort();

  return sorted.every((value, index) => value === b[index]);
}

/** Reads one item with every field, trash included, skipping access. */
export async function loadItem(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  { kind, id }: { kind: DriveItemKind; id: DocID },
): Promise<DriveItemDoc | undefined> {
  return req.frogbot
    .findByID({
      collection: collectionOf(runtime, kind),
      id,
      depth: 0,
      trash: true,
      showHiddenFields: true,
      overrideAccess: true,
      req,
    })
    .catch(() => undefined);
}

/** The lists of the folder an item sits in, and its pending recompute, or none at the root. */
export async function parentLists(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  parent: DocID | undefined,
): Promise<DriveParent | undefined> {
  if (parent === undefined) return undefined;

  const folder = await loadItem(runtime, req, { kind: 'folder', id: parent });

  if (!folder) return undefined;

  return {
    readers: folder.readers ?? [],
    editors: folder.editors ?? [],
    ...(folder.drivePending ? { pending: folder.drivePending } : {}),
  };
}

/**
 * Refuses unless the collection's own access, Drive's joined with the app's, allows `operation` on
 * every one of `ids`, so a bulk write never quietly skips or overrides a single item.
 */
export async function assertAllowed(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind: DriveItemKind,
  operation: DriveOperation,
  ids: DocID[],
): Promise<void> {
  if (ids.length === 0) return;

  const slug = collectionOf(runtime, kind);
  const payloadReq = toPayloadRequest(req);
  const rule = payloadReq.payload.collections[slug]?.config.access[operation] as
    ((args: { req: typeof payloadReq }) => AccessResult | Promise<AccessResult>) | undefined;

  const allowed = rule ? await rule({ req: payloadReq }) : false;

  if (allowed === true) return;

  const matched =
    allowed === false
      ? 0
      : (
          await req.frogbot.count({
            collection: slug,
            where: { and: [allowed, { id: { in: ids } }] },
            trash: true,
            overrideAccess: true,
            req,
          })
        ).totalDocs;

  if (matched < new Set(ids.map(String)).size) throw driveError('drive.forbidden');
}

const PERSON_FIELDS = ['id', 'name', 'email'];

/**
 * A person as an item returns them: an id stays an id, and a populated user keeps only its id,
 * name, email and title field, so whoever can read a shared item never gets the owner's or a
 * grantee's sessions, budget or other private fields.
 */
export function trimPerson(runtime: DriveRuntime, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;

  const user = value as Record<string, unknown>;
  const fields = runtime.userTitle ? [...PERSON_FIELDS, runtime.userTitle] : PERSON_FIELDS;

  return Object.fromEntries(
    fields.filter((field) => user[field] !== undefined).map((field) => [field, user[field]]),
  );
}

/** An item's `owner` and grant users trimmed with `trimPerson`. */
export function trimPeople<T extends Record<string, unknown>>(runtime: DriveRuntime, doc: T): T {
  if (typeof doc !== 'object' || doc === null) return doc;

  const next: Record<string, unknown> = { ...doc };

  if ('owner' in next) next.owner = trimPerson(runtime, next.owner);

  if (Array.isArray(next.grants)) {
    next.grants = next.grants.map((grant: unknown) =>
      typeof grant === 'object' && grant !== null && 'user' in grant
        ? { ...grant, user: trimPerson(runtime, grant.user) }
        : grant,
    );
  }

  return next as T;
}
