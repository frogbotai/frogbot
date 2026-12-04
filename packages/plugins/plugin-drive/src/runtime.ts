import type { DocID, FrogBotRequest } from 'frogbot';

import type { DriveCanShare, DriveGrant, DriveItemKind } from './types.js';

/** What the plugin resolved from the app's config, shared by its hooks, access and endpoints. */
export type DriveRuntime = {
  filesSlug: string;
  foldersSlug: string;
  /** The relationship field that files a file or folder into its parent folder. */
  folderField: string;
  usersSlug: string;
  resolveRoles: (req: FrogBotRequest) => string[];
  canShare?: DriveCanShare;
  recomputeLimit: number;
};

export const EVERYONE = 'everyone';

export const PENDING_SLUG = 'drive-pending';

export const RECOMPUTE_TASK = 'drive-recompute';

export const TEXT_TASK = 'drive-text';

/** The access fields every Drive item stores. */
export type DriveLists = { readers: string[]; editors: string[] };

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
export function requestSubjects(runtime: DriveRuntime, req: FrogBotRequest): string[] {
  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  if (!user || user.id === undefined) return [];

  const subjects = [EVERYONE, ...runtime.resolveRoles(req).map((role) => `role:${role}`)];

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

/** The lists of the folder an item sits in, or none at the root. */
export async function parentLists(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  parent: DocID | undefined,
): Promise<DriveLists | undefined> {
  if (parent === undefined) return undefined;

  const folder = await loadItem(runtime, req, { kind: 'folder', id: parent });

  return folder ? { readers: folder.readers ?? [], editors: folder.editors ?? [] } : undefined;
}
