import { type DocID, type Endpoint, type FrogBotRequest, toStoredID, type Where } from 'frogbot';

import { accessibleItems } from './access.js';
import { PURGE_CONTEXT_KEY } from './collections.js';
import { asItems, driveEndpoint, isDocID } from './endpoints/shared.js';
import { driveError } from './errors.js';
import { forgetMarks } from './marks.js';
import {
  activeKinds,
  ancestors,
  assertAllowed,
  chunks,
  collectionOf,
  type DriveItemDoc,
  type DriveRuntime,
  idLists,
  parentOf,
  subtree,
  writeEach,
} from './runtime.js';
import type { DriveItem } from './types.js';

const TRASH_DAYS = 30;

async function editable(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<(item: DriveItem) => DriveItemDoc> {
  const seen = new Map<string, DriveItemDoc>();
  const edits = new Set<string>();

  const stored = ({ kind, id }: DriveItem) => {
    const collection = collectionOf(runtime, kind);

    return (
      toStoredID({ collection, id, req }) ?? toStoredID({ collection, id: Number(id), req }) ?? []
    );
  };

  for (const kind of activeKinds(runtime)) {
    for (const ids of idLists(items.filter((item) => item.kind === kind).flatMap(stored))) {
      for (const doc of await accessibleItems(runtime, req, kind, ids, 'view')) {
        seen.set(keyOf({ kind, id: doc.id }), doc);
      }

      for (const { id } of await accessibleItems(runtime, req, kind, ids, 'edit')) {
        edits.add(keyOf({ kind, id }));
      }
    }
  }

  return (item) => {
    const key = `${item.kind}:${String(stored(item))}`;
    const doc = seen.get(key);

    if (!doc) throw driveError('drive.not-found');

    if (!edits.has(key)) throw driveError('drive.forbidden');

    return doc;
  };
}

function keyOf(item: DriveItem): string {
  return `${item.kind}:${String(item.id)}`;
}

function unique(items: readonly DriveItem[]): DriveItem[] {
  return [...new Map(items.map((item) => [keyOf(item), item])).values()];
}

function byKind(items: readonly DriveItem[], kind: DriveItem['kind']): DocID[] {
  return items.filter((item) => item.kind === kind).map(({ id }) => id);
}

async function matching(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
  where: Where,
): Promise<DriveItem[]> {
  const found: DriveItem[] = [];

  for (const kind of activeKinds(runtime)) {
    for (const part of chunks(byKind(items, kind))) {
      const { docs } = await req.frogbot.find({
        collection: collectionOf(runtime, kind),
        where: { and: [{ id: { in: part } }, where] },
        select: { deletedAt: true },
        depth: 0,
        trash: true,
        pagination: false,
        overrideAccess: true,
        req,
      });

      found.push(...docs.map((doc) => ({ kind, id: (doc as { id: DocID }).id })));
    }
  }

  return found;
}

async function setDeletedAt(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
  deletedAt: string | null,
): Promise<void> {
  for (const kind of activeKinds(runtime)) {
    await assertAllowed(runtime, req, kind, 'update', byKind(items, kind));
  }

  for (const kind of activeKinds(runtime)) {
    await writeEach(req, collectionOf(runtime, kind), byKind(items, kind), { deletedAt });
  }
}

/**
 * Moves items to the trash, each folder with everything inside it that isn't in the trash yet,
 * all with one `deletedAt`, so restoring the folder brings back exactly what went with it.
 */
export async function trashItems(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<number> {
  const docOf = await editable(runtime, req, items);
  const live = items.filter((item) => !docOf(item).deletedAt);
  const inside: DriveItem[] = [];

  for (const folder of byKind(live, 'folder')) {
    inside.push(...(await subtree(runtime, req, folder)).flat());
  }

  const liveInside = await matching(runtime, req, inside, { deletedAt: { exists: false } });
  const all = unique([...live, ...liveInside]);

  await setDeletedAt(runtime, req, all, new Date().toISOString());

  return all.length;
}

/** Deletes items for good, each folder with everything inside it, stored files included. */
export async function deleteItems(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<number> {
  const docOf = await editable(runtime, req, items);

  if (items.some((item) => !docOf(item).deletedAt)) {
    throw driveError('drive.invalid', 'Move it to the trash first.');
  }

  const selected = await Promise.all(
    unique(items).map(async (item) => ({
      item,
      levels: item.kind === 'folder' ? await subtree(runtime, req, item.id) : [],
    })),
  );

  const nested = new Set(selected.flatMap(({ levels }) => levels.flat().map(keyOf)));
  const trees = selected.filter(({ item }) => !nested.has(keyOf(item)));
  const all = trees.flatMap(({ item, levels }) => [item, ...levels.flat()]);

  for (const kind of activeKinds(runtime)) {
    await assertAllowed(runtime, req, kind, 'delete', byKind(all, kind));
  }

  let count = 0;

  req.context[PURGE_CONTEXT_KEY] = true;

  try {
    for (const { item, levels } of trees) {
      count += await deleteTree(runtime, req, item, levels);
    }
  } finally {
    delete req.context[PURGE_CONTEXT_KEY];
  }

  return count;
}

async function deleteTree(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
  levels: DriveItem[][],
): Promise<number> {
  const contentsFirst = activeKinds(runtime).reverse();
  let count = 0;

  for (const level of [...levels.reverse(), [item]]) {
    for (const kind of contentsFirst) {
      const ids = byKind(level, kind);

      if (ids.length === 0) continue;

      const { docs, errors } = await req.frogbot.delete({
        collection: collectionOf(runtime, kind),
        where: { id: { in: ids } },
        trash: true,
        depth: 0,
        overrideAccess: false,
        req,
      });

      if (errors.length > 0 || docs.length < ids.length) throw driveError('drive.forbidden');

      count += docs.length;
    }

    await forgetMarks(req, level);
  }

  return count;
}

/**
 * Restores items from the trash. A folder brings back what was trashed with it; an item whose
 * folder is still in the trash also brings back that folder and the folders above it, only the
 * folders, so it lands where it was.
 */
export async function restoreItems(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<number> {
  const docOf = await editable(runtime, req, items);
  const folders = new Map<string, DriveItemDoc | null>();
  const restored: DriveItem[] = [];

  for (const item of items) {
    const doc = docOf(item);

    if (!doc.deletedAt) continue;

    restored.push(item);

    if (item.kind === 'folder') {
      const inside = (await subtree(runtime, req, item.id)).flat();

      restored.push(
        ...(await matching(runtime, req, inside, { deletedAt: { equals: doc.deletedAt } })),
      );
    }

    for (const folder of await ancestors(runtime, req, parentOf(runtime, doc), folders)) {
      if (folder.deletedAt) restored.push({ kind: 'folder', id: folder.id });
    }
  }

  const all = unique(restored);

  await setDeletedAt(runtime, req, all, null);

  return all.length;
}

function itemsOf(body: Record<string, unknown>): DriveItem[] {
  if (body.items === undefined && isDocID(body.folder)) {
    return [{ kind: 'folder', id: body.folder }];
  }

  const items = asItems(body.items);

  if (!items) {
    throw driveError(
      'drive.invalid',
      '`items` lists 1 to 500 `{ kind, id }`, or `folder` is a folder id.',
    );
  }

  return items;
}

/**
 * `POST /api/drive/purge`: `mode: 'trash'` moves `items` (or one `folder`) to the trash, each
 * folder with everything inside it; `mode: 'delete'` deletes them for good, stored files included.
 * Needs edit access to each item, which reaches everything inside it.
 */
export function purgeEndpoint(runtime: DriveRuntime): Endpoint {
  return driveEndpoint({
    path: '/drive/purge',
    transaction: true,
    run: async (req, body) => {
      const mode = body.mode;

      if (mode !== 'trash' && mode !== 'delete') {
        throw driveError('drive.invalid', '`mode` is trash or delete.');
      }

      const items = itemsOf(body);
      const count =
        mode === 'trash'
          ? await trashItems(runtime, req, items)
          : await deleteItems(runtime, req, items);

      return Response.json({ mode, count });
    },
  });
}

/** `POST /api/drive/restore`: restores `items` from the trash, as `restoreItems` describes. */
export function restoreEndpoint(runtime: DriveRuntime): Endpoint {
  return driveEndpoint({
    path: '/drive/restore',
    transaction: true,
    run: async (req, body) =>
      Response.json({ count: await restoreItems(runtime, req, itemsOf(body)) }),
  });
}

const PURGE_BATCH = 500;

/** The `drive-purge` job: deletes for good everything trashed more than `TRASH_DAYS` days ago. */
export async function purgeExpired(runtime: DriveRuntime, req: FrogBotRequest): Promise<number> {
  req.context[PURGE_CONTEXT_KEY] = true;

  try {
    return await deleteExpired(runtime, req);
  } finally {
    delete req.context[PURGE_CONTEXT_KEY];
  }
}

async function deleteExpired(runtime: DriveRuntime, req: FrogBotRequest): Promise<number> {
  const before = new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let count = 0;

  for (const kind of activeKinds(runtime).reverse()) {
    const collection = collectionOf(runtime, kind);

    for (;;) {
      const { docs: expired } = await req.frogbot.find({
        collection,
        where: { deletedAt: { less_than: before } },
        select: { deletedAt: true },
        sort: 'id',
        limit: PURGE_BATCH,
        depth: 0,
        trash: true,
        overrideAccess: true,
        req,
      });

      if (expired.length === 0) break;

      const { docs } = await req.frogbot.delete({
        collection,
        where: { id: { in: expired.map((doc) => (doc as { id: DocID }).id) } },
        trash: true,
        depth: 0,
        overrideAccess: true,
        req,
      });

      count += docs.length;

      await forgetMarks(
        req,
        docs.map((doc) => ({ kind, id: (doc as { id: DocID }).id })),
      );

      if (docs.length === 0) break;
    }
  }

  return count;
}
