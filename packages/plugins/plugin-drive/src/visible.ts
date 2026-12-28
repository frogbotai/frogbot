import { AsyncLocalStorage } from 'node:async_hooks';

import { type DocID, filenameWhere, type FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { relationId } from './entry.js';
import {
  childIds,
  collectionOf,
  type DriveItemDoc,
  type DriveRuntime,
  driveUser,
  parentOf,
} from './runtime.js';
import type { DriveItemKind } from './types.js';

const VISIBLE_CONTEXT_KEY = 'driveVisibleFolders';

const ALL_CONTEXT_KEY = 'driveAccessToAll';

/** The folders a person can see, and those of them they can edit, trash included. */
export type DriveVisible = { read: DocID[]; edit: DocID[] };

/**
 * The items a rule is asked about: one record, several of one kind, or a stored file's name. With
 * `versions`, the rule may also be tested against the record's saved versions, and `id` may be the
 * id of one of them.
 */
export type DriveTarget = { id: DocID; versions?: true } | { ids: DocID[] } | { filename: string };

type FolderLevel = { id: DocID; edit: boolean };

type Cached<T> = { who: string; value: Promise<T>; settled?: true; stale?: true };

const insideWalk = new AsyncLocalStorage<true>();

function who(req: FrogBotRequest): string | undefined {
  const user = req.user as { id?: DocID; collection?: string } | null | undefined;

  return user && user.id !== undefined ? `${user.collection ?? ''}:${String(user.id)}` : undefined;
}

function remembered<T>(req: FrogBotRequest, key: string, person: string): Cached<T> | undefined {
  const entry = req.context[key] as Cached<T> | undefined;

  return entry?.who === person && !entry.stale ? entry : undefined;
}

function once<T>(
  req: FrogBotRequest,
  key: string,
  person: string,
  load: () => Promise<T>,
): Promise<T> {
  const known = remembered<T>(req, key, person);

  if (known) return known.settled || !insideWalk.getStore() ? known.value : load();

  const entry: Cached<T> = { who: person, value: insideWalk.run(true, load) };

  entry.value.then(
    () => {
      entry.settled = true;
    },
    () => {
      entry.stale = true;
    },
  );

  req.context[key] = entry;

  return entry.value;
}

/** Whether the request's user skips Drive's rule, asked once per request. */
export async function hasAccessToAll(runtime: DriveRuntime, req: FrogBotRequest): Promise<boolean> {
  const person = who(req);

  if (!runtime.userHasAccessToAll || person === undefined) return false;

  const known = req.context[ALL_CONTEXT_KEY] as { who: string; value: boolean } | undefined;

  if (known?.who === person) return known.value;

  const value = (await runtime.userHasAccessToAll({ req })) === true;

  req.context[ALL_CONTEXT_KEY] = { who: person, value };

  return value;
}

/** Forget the folders worked out for this request, after it created a folder or changed one's sharing. */
export function forgetVisible(req: FrogBotRequest): void {
  for (const [key, known] of Object.entries(req.context)) {
    if (key.startsWith(VISIBLE_CONTEXT_KEY)) (known as Cached<DriveVisible>).stale = true;
  }
}

function sharedDirectly(runtime: DriveRuntime, me: DocID | undefined): Where {
  return {
    or: [
      { everyone: { in: ['view', 'edit'] } },
      ...(me === undefined
        ? []
        : [{ owner: { equals: me } }, { viewers: { in: [me] } }, { editors: { in: [me] } }]),
    ],
  };
}

function editsDirectly(doc: Record<string, unknown>, me: DocID | undefined): boolean {
  if (doc.everyone === 'edit') return true;

  if (me === undefined) return false;

  const editors = Array.isArray(doc.editors) ? doc.editors.map(relationId) : [];

  return (
    String(relationId(doc.owner)) === String(me) || editors.some((id) => String(id) === String(me))
  );
}

async function sharedFolders(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  among?: DocID[],
): Promise<FolderLevel[]> {
  const me = driveUser(runtime, req);
  const shared = sharedDirectly(runtime, me);
  const { docs } = await req.frogbot.find({
    collection: runtime.foldersSlug,
    where: among ? { and: [{ id: { in: among } }, shared] } : shared,
    select: { owner: true, editors: true, everyone: true },
    depth: 0,
    trash: true,
    pagination: false,
    overrideAccess: true,
    req,
  });

  return docs.map((doc) => ({ id: doc.id, edit: editsDirectly(doc, me) }));
}

async function spread(
  shared: FolderLevel[],
  inside: (folders: DocID[]) => DocID[] | Promise<DocID[]>,
): Promise<DriveVisible> {
  const level = new Map(shared.map((entry) => [String(entry.id), entry]));
  let frontier = shared;

  while (frontier.length > 0) {
    const next: FolderLevel[] = [];

    for (const edit of [true, false]) {
      const parents = frontier.filter((entry) => entry.edit === edit).map(({ id }) => id);

      for (const id of await inside(parents)) {
        const known = level.get(String(id));

        if (known && (known.edit || !edit)) continue;

        const entry = { id, edit };

        level.set(String(id), entry);
        next.push(entry);
      }
    }

    frontier = next;
  }

  const all = [...level.values()];

  return { read: all.map(({ id }) => id), edit: all.filter((e) => e.edit).map(({ id }) => id) };
}

async function walk(runtime: DriveRuntime, req: FrogBotRequest): Promise<DriveVisible> {
  return spread(await sharedFolders(runtime, req), (folders) =>
    childIds(runtime, req, runtime.foldersSlug, folders),
  );
}

async function walkAbove(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folders: DocID[],
): Promise<DriveVisible> {
  const above = new Map<string, { id: DocID; parent: DocID | undefined }>();
  let next = folders;

  while (next.length > 0) {
    const { docs } = await req.frogbot.db.find<DriveItemDoc>({
      collection: runtime.foldersSlug,
      where: { id: { in: next } },
      select: { [runtime.folderField]: true },
      pagination: false,
      req,
    });

    const rows = docs.map((doc) => ({ id: doc.id, parent: parentOf(runtime, doc) }));

    for (const row of rows) above.set(String(row.id), row);

    next = rows.flatMap(({ parent }) =>
      parent === undefined || above.has(String(parent)) ? [] : [parent],
    );
  }

  const chain = [...above.values()];
  const ids = chain.map(({ id }) => id);

  return spread(await sharedFolders(runtime, req, ids), (parents) => {
    const from = new Set(parents.map(String));

    return chain
      .filter(({ parent }) => parent !== undefined && from.has(String(parent)))
      .map(({ id }) => id);
  });
}

function canWalkUp(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind: DriveItemKind,
  target: DriveTarget,
): boolean {
  const { flattenedFields, versions } = req.frogbot.collections[collectionOf(runtime, kind)].config;

  if (!versions) return true;

  if ('filename' in target) return !versions.drafts;

  return !('versions' in target) || !flattenedFields.some(({ name }) => name === 'id');
}

async function foldersHolding(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind: DriveItemKind,
  target: DriveTarget,
): Promise<DocID[] | undefined> {
  const collection = collectionOf(runtime, kind);
  const { upload, versions } = req.frogbot.collections[collection].config;
  const select: Record<string, true> = { [runtime.folderField]: true };
  const holding = new Set<DocID>();

  const { docs } = await req.frogbot.db.find<DriveItemDoc>({
    collection,
    where:
      'id' in target
        ? { id: { equals: target.id } }
        : 'ids' in target
          ? { id: { in: target.ids } }
          : filenameWhere({ filename: target.filename, upload: upload || undefined }),
    select,
    pagination: false,
    req,
  });

  const checksVersions = 'id' in target && target.versions;

  if (checksVersions && docs.length === 0) return undefined;

  for (const doc of docs) {
    const folder = parentOf(runtime, doc);

    if (folder !== undefined) holding.add(folder);
  }

  if (checksVersions && versions) {
    const field = `version.${runtime.folderField}`;

    const saved = await req.frogbot.db.findVersions<DriveItemDoc>({
      collection,
      where: {
        and: [
          { or: [{ parent: { equals: docs[0].id } }, { id: { equals: target.id } }] },
          { [field]: { exists: true } },
          ...[...holding].map((folder) => ({ [field]: { not_equals: folder } })),
        ],
      },
      select: { version: select },
      pagination: false,
      req,
    });

    for (const { version } of saved.docs) {
      const folder = parentOf(runtime, version);

      if (folder !== undefined) holding.add(folder);
    }
  }

  return [...holding];
}

/**
 * The folders the request's user can see: those they own, are a viewer or editor of, or whose
 * general access is set, and every folder inside them, however deep. Each is editable when the
 * nearest such folder above it, or itself, lets them edit. Worked out once per request.
 */
export async function visibleFolders(
  runtime: DriveRuntime,
  req: FrogBotRequest,
): Promise<DriveVisible> {
  const person = who(req);

  if (person === undefined) return { read: [], edit: [] };

  return once(req, VISIBLE_CONTEXT_KEY, person, () => walk(runtime, req));
}

/**
 * `visibleFolders` for a rule about a `target`: only the folders that hold it, or held a saved version
 * of it, and the folders above them. Uses the whole list when the request has already worked it out,
 * and for an id no record has.
 */
export async function visibleAbove(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  kind: DriveItemKind,
  target: DriveTarget,
): Promise<DriveVisible> {
  const person = who(req);

  if (person === undefined) return { read: [], edit: [] };

  if (remembered(req, VISIBLE_CONTEXT_KEY, person) || !canWalkUp(runtime, req, kind, target)) {
    return visibleFolders(runtime, req);
  }

  const folders = await foldersHolding(runtime, req, kind, target);

  if (!folders) return visibleFolders(runtime, req);

  if (folders.length === 0) return { read: [], edit: [] };

  return once(req, `${VISIBLE_CONTEXT_KEY}:${JSON.stringify(folders)}`, person, () =>
    walkAbove(runtime, req, folders),
  );
}
