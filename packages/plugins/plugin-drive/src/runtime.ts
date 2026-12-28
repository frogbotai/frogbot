import {
  type AccessResult,
  type AnyArtifactKind,
  type DocID,
  executeAccess,
  type FrogBotRequest,
  type Where,
} from 'frogbot';

import { DRIVE_KINDS } from './constants.js';
import { relationId } from './entry.js';
import { driveError } from './errors.js';
import type {
  DriveCanShare,
  DriveItem,
  DriveItemKind,
  DriveLevel,
  DriveSharing,
  DriveUserHasAccessToAll,
} from './types.js';

/** What the plugin resolved from the app's config, shared by its hooks, access and endpoints. */
export type DriveRuntime = {
  filesSlug: string;
  foldersSlug: string;
  /** Present when chat artifacts are enabled and adopted into Drive. */
  artifactsSlug?: string;
  /** Registered artifact kinds discovered when `frogbot-chat-artifacts` is adopted. */
  artifactKinds: readonly AnyArtifactKind[];
  /** Whether the raw `file: true` collection should be hidden from the admin sidebar. */
  hideFilesCollection: boolean;
  /** The relationship field that files an item into its parent folder. */
  folderField: string;
  usersSlug: string;
  /** The users collection's title field, kept with the name and email when Drive trims a person it returns. */
  userTitle?: string;
  canShare?: DriveCanShare;
  userHasAccessToAll?: DriveUserHasAccessToAll;
  /** The files collection's first search index, which `drive_search` uses. */
  searchIndex?: string;
};

export type DriveOperation = 'create' | 'read' | 'update' | 'delete';

/** Where the plugin keeps its runtime under the app config's `custom`. */
export const CUSTOM_KEY = 'plugin-drive';

export const ADOPT_TASK = 'drive-adopt';

export const MARKS_SLUG = 'drive-marks';

export const PURGE_TASK = 'drive-purge';

export const TEXT_TASK = 'drive-text';

export type DriveItemDoc = {
  id: DocID;
  owner?: unknown;
  viewers?: unknown[] | null;
  editors?: unknown[] | null;
  everyone?: DriveLevel | null;
  deletedAt?: string | null;
  [field: string]: unknown;
};

export function collectionOf(runtime: DriveRuntime, kind: DriveItemKind): string {
  if (kind === 'folder') return runtime.foldersSlug;

  if (kind === 'artifact') {
    if (!runtime.artifactsSlug) {
      throw driveError('drive.invalid', 'Artifacts are not enabled in this app.');
    }

    return runtime.artifactsSlug;
  }

  return runtime.filesSlug;
}

/** The Drive item kinds active in this app (`folder`, `file`, and `artifact` when chat artifacts exist). */
export function activeKinds(runtime: DriveRuntime): DriveItemKind[] {
  return runtime.artifactsSlug ? [...DRIVE_KINDS] : ['folder', 'file'];
}

export function parentOf(runtime: DriveRuntime, doc: Record<string, unknown>): DocID | undefined {
  return relationId(doc[runtime.folderField]);
}

/** An item's sharing as plain ids. */
export function sharingOf(doc: Record<string, unknown>): DriveSharing {
  const ids = (value: unknown) =>
    Array.isArray(value) ? value.map(relationId).filter((id): id is DocID => id !== undefined) : [];

  return {
    viewers: ids(doc.viewers),
    editors: ids(doc.editors),
    everyone: doc.everyone === 'view' || doc.everyone === 'edit' ? doc.everyone : null,
  };
}

/** The signed-in user's id when they are one of the app's users, who can own and be shared with. */
export function driveUser(runtime: DriveRuntime, req: FrogBotRequest): DocID | undefined {
  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  if (!user || user.id === undefined) return undefined;

  return (user.collection ?? runtime.usersSlug) === runtime.usersSlug ? user.id : undefined;
}

/** Which of these user ids still exist, as strings. */
export async function existingUsers(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  ids: DocID[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();

  const { docs } = await req.frogbot.find({
    collection: runtime.usersSlug,
    where: { id: { in: ids } },
    select: {},
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return new Set(docs.map((doc) => String(doc.id)));
}

/** Splits `values` into lists of at most `size`, so an `in` query never grows unbounded. */
export function chunks<T>(values: readonly T[], size = 500): T[][] {
  const out: T[][] = [];

  for (let index = 0; index < values.length; index += size) {
    out.push(values.slice(index, index + size));
  }

  return out;
}

/** `ids` in lists to look up together. One with other characters than `[\w-]` is alone: D1 refuses it in a list. */
export function idLists(ids: readonly DocID[]): DocID[][] {
  const listed = (id: DocID) => /^[\w-]+$/.test(String(id));
  const alone = ids.filter((id) => !listed(id)).map((id) => [id]);

  return [ids.filter(listed), ...alone].filter((list) => list.length > 0);
}

/** A filter for the records with one of `ids`, a list from `idLists`. */
export function idIn(ids: DocID[]): Where {
  return { id: ids.length === 1 ? { equals: ids[0] } : { in: ids } };
}

/** The items of one collection directly inside any of `parents`, trash included. */
export async function childIds(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  collection: string,
  parents: DocID[],
): Promise<DocID[]> {
  const ids: DocID[] = [];

  for (const part of chunks(parents)) {
    const { docs } = await req.frogbot.find({
      collection,
      where: { [runtime.folderField]: { in: part } },
      select: { [runtime.folderField]: true },
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
      req,
    });

    ids.push(...docs.map((doc) => (doc as { id: DocID }).id));
  }

  return ids;
}

/** Everything inside a folder, a level at a time from the top, trash included. */
export async function subtree(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: DocID,
): Promise<DriveItem[][]> {
  const levels: DriveItem[][] = [];
  const seen = new Set([String(folder)]);
  let parents: DocID[] = [folder];

  while (parents.length > 0) {
    const folders = (await childIds(runtime, req, runtime.foldersSlug, parents)).filter(
      (id) => !seen.has(String(id)),
    );

    const files = await childIds(runtime, req, runtime.filesSlug, parents);
    const artifacts = runtime.artifactsSlug
      ? await childIds(runtime, req, runtime.artifactsSlug, parents)
      : [];

    for (const id of folders) seen.add(String(id));

    const level: DriveItem[] = [
      ...folders.map((id) => ({ kind: 'folder' as const, id })),
      ...files.map((id) => ({ kind: 'file' as const, id })),
      ...artifacts.map((id) => ({ kind: 'artifact' as const, id })),
    ];

    if (level.length > 0) levels.push(level);

    parents = folders;
  }

  return levels;
}

/** Writes the same fields to each row straight to the database, without hooks or a new version. */
export async function writeEach(
  req: FrogBotRequest,
  collection: string,
  ids: DocID[],
  data: Record<string, unknown>,
): Promise<void> {
  for (const id of ids) {
    await req.frogbot.db.updateOne({
      collection,
      id,
      data,
      req,
      returning: false,
    });
  }
}

/**
 * Rewrites fields on a row's saved versions, keeping each one's `updatedAt`. A version `patch`
 * returns nothing for stays as it is.
 */
export async function patchVersions(
  req: FrogBotRequest,
  collection: string,
  parent: DocID,
  patch: (version: Record<string, unknown>) => Record<string, unknown> | undefined,
): Promise<void> {
  const { docs } = await req.frogbot.db.findVersions({
    collection,
    where: { parent: { equals: parent } },
    pagination: false,
    req,
  });

  for (const row of docs as {
    id: DocID;
    updatedAt: string;
    version: Record<string, unknown>;
  }[]) {
    const change = patch(row.version);

    if (!change) continue;

    await req.frogbot.db.updateVersion({
      collection,
      id: row.id,
      versionData: { version: { ...row.version, ...change }, updatedAt: row.updatedAt },
      req,
      returning: false,
    });
  }
}

/** Reads one item with every field, trash included, skipping access, or null when it is missing. */
export async function loadItem(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  { kind, id }: { kind: DriveItemKind; id: DocID },
): Promise<DriveItemDoc | null> {
  return req.frogbot.findByID({
    collection: collectionOf(runtime, kind),
    id,
    depth: 0,
    trash: true,
    showHiddenFields: true,
    disableErrors: true,
    overrideAccess: true,
    req,
  });
}

/** The folder `from` and the folders above it, nearest first, trash included. */
export async function ancestors(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  from: DocID | undefined,
  cache = new Map<string, DriveItemDoc | null>(),
): Promise<DriveItemDoc[]> {
  const chain: DriveItemDoc[] = [];
  let current = from;

  while (current !== undefined && !chain.some(({ id }) => String(id) === String(current))) {
    const key = String(current);

    if (!cache.has(key)) {
      cache.set(key, await loadItem(runtime, req, { kind: 'folder', id: current }));
    }

    const doc = cache.get(key);

    if (!doc) break;

    chain.push(doc);
    current = parentOf(runtime, doc);
  }

  return chain;
}

async function operationAccess(
  req: FrogBotRequest,
  slug: string,
  operation: DriveOperation,
): Promise<AccessResult> {
  const rule = req.frogbot.collections[slug]?.config.access[operation];

  return rule ? await executeAccess({ disableErrors: true, req, slug }, rule) : false;
}

/** Checks a browse page with the same collection rule as bulk writes, once per item kind. */
export async function editableItems(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<Set<string>> {
  const editable = new Set<string>();

  for (const kind of new Set(items.map((item) => item.kind))) {
    const collection = collectionOf(runtime, kind);
    const allowed = await operationAccess(req, collection, 'update');

    if (!allowed) continue;
    const rows = items.filter((item) => item.kind === kind);
    const matches =
      allowed === true
        ? rows
        : (
            await req.frogbot.find({
              collection,
              where: { and: [allowed, { id: { in: rows.map(({ id }) => id) } }] },
              select: { id: true },
              depth: 0,
              trash: true,
              pagination: false,
              overrideAccess: true,
              req,
            })
          ).docs;

    for (const { id } of matches) editable.add(`${kind}:${String(id)}`);
  }

  return editable;
}

/** Whether the collection's access rule for `operation` allows it on every one of `ids`. */
export async function allowsAll(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind: DriveItemKind,
  operation: DriveOperation,
  ids: DocID[],
): Promise<boolean> {
  if (ids.length === 0) return true;

  const slug = collectionOf(runtime, kind);
  const allowed = await operationAccess(req, slug, operation);

  if (typeof allowed === 'boolean') return allowed;

  const { totalDocs } = await req.frogbot.count({
    collection: slug,
    where: { and: [allowed, { id: { in: ids } }] },
    trash: true,
    overrideAccess: true,
    req,
  });

  return totalDocs >= new Set(ids.map(String)).size;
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
  if (!(await allowsAll(runtime, req, kind, operation, ids))) throw driveError('drive.forbidden');
}

const PERSON_FIELDS = ['id', 'name', 'email'];

/**
 * A person as an item returns them: an id stays an id, and a populated user keeps only its id,
 * name, email and title field, so whoever can read a shared item never gets the owner's or a
 * viewer's or editor's sessions, budget or other private fields.
 */
export function trimPerson(runtime: DriveRuntime, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;

  const user = value as Record<string, unknown>;
  const fields = runtime.userTitle ? [...PERSON_FIELDS, runtime.userTitle] : PERSON_FIELDS;

  return Object.fromEntries(
    fields.filter((field) => user[field] !== undefined).map((field) => [field, user[field]]),
  );
}

/** An item's `owner`, `viewers` and `editors` trimmed with `trimPerson`. */
export function trimPeople<T extends Record<string, unknown>>(runtime: DriveRuntime, doc: T): T {
  if (typeof doc !== 'object' || doc === null) return doc;

  const next: Record<string, unknown> = { ...doc };

  if ('owner' in next) next.owner = trimPerson(runtime, next.owner);

  for (const list of ['viewers', 'editors']) {
    const people = next[list];

    if (Array.isArray(people)) next[list] = people.map((person) => trimPerson(runtime, person));
  }

  return next as T;
}
