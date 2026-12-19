import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import { canAccess } from './access.js';
import { PURGE_CONTEXT_KEY } from './collections.js';
import { asItems, failure, isDocID, readBody, requireUser } from './endpoints/shared.js';
import { driveError } from './errors.js';
import { forgetMarks } from './marks.js';
import {
  activeKinds,
  assertAllowed,
  collectionOf,
  type DriveItemDoc,
  type DriveRuntime,
  loadItem,
  parentOf,
  subtree,
  writeEach,
} from './runtime.js';
import type { DriveItem } from './types.js';

/** Items in the trash longer than this are deleted for good by the daily `drive-purge` job. */
export const TRASH_DAYS = 30;

async function editable(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
): Promise<DriveItemDoc> {
  const doc = await loadItem(runtime, req, item);

  if (!doc || !(await canAccess(runtime, req, item, 'view', { trash: true }))) {
    throw driveError('drive.not-found');
  }

  if (!(await canAccess(runtime, req, item, 'edit', { trash: true }))) {
    throw driveError('drive.forbidden');
  }

  return doc;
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

async function liveInside(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folders: readonly DocID[],
): Promise<DriveItem[]> {
  const inside: DriveItem[] = [];

  for (const folder of folders) inside.push(...(await subtree(runtime, req, folder)).flat());

  const live: DriveItem[] = [];

  for (const kind of activeKinds(runtime)) {
    const ids = byKind(inside, kind);

    if (ids.length === 0) continue;

    const { docs } = await req.frogbot.find({
      collection: collectionOf(runtime, kind),
      where: { id: { in: ids } },
      select: { deletedAt: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
      req,
    });

    live.push(...docs.map((doc) => ({ kind, id: (doc as { id: DocID }).id })));
  }

  return live;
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
  const live: DriveItem[] = [];

  for (const item of items) {
    if (!(await editable(runtime, req, item)).deletedAt) live.push(item);
  }

  const deletedAt = new Date().toISOString();
  const inside = await liveInside(runtime, req, byKind(live, 'folder'));
  const all = unique([...live, ...inside]);

  for (const kind of activeKinds(runtime)) {
    await assertAllowed(runtime, req, kind, 'update', byKind(all, kind));
  }

  for (const kind of activeKinds(runtime)) {
    await writeEach(req, collectionOf(runtime, kind), byKind(all, kind), { deletedAt });
  }

  return all.length;
}

/** Deletes items for good, each folder with everything inside it, stored files included. */
export async function deleteItems(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  items: readonly DriveItem[],
): Promise<number> {
  for (const item of items) {
    if (!(await editable(runtime, req, item)).deletedAt) {
      throw driveError('drive.invalid', 'Move it to the trash first.');
    }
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
  let count = 0;

  const deleteOrder: DriveItem['kind'][] = runtime.artifactsSlug
    ? ['artifact', 'file', 'folder']
    : ['file', 'folder'];

  for (const level of [...levels.reverse(), [item]]) {
    for (const kind of deleteOrder) {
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
  const restored: DriveItem[] = [];

  for (const item of items) {
    const doc = await editable(runtime, req, item);

    if (!doc.deletedAt) continue;

    restored.push(item);

    if (item.kind === 'folder') {
      for (const level of await subtree(runtime, req, item.id)) {
        for (const kind of activeKinds(runtime)) {
          const ids = byKind(level, kind);

          if (ids.length === 0) continue;

          const { docs } = await req.frogbot.find({
            collection: collectionOf(runtime, kind),
            where: { and: [{ id: { in: ids } }, { deletedAt: { equals: doc.deletedAt } }] },
            select: { deletedAt: true },
            depth: 0,
            trash: true,
            pagination: false,
            overrideAccess: true,
            req,
          });

          restored.push(...docs.map((child) => ({ kind, id: (child as { id: DocID }).id })));
        }
      }
    }

    const seen = new Set<string>();
    let parent = parentOf(runtime, doc);

    while (parent !== undefined && !seen.has(String(parent))) {
      seen.add(String(parent));

      const folder = await loadItem(runtime, req, { kind: 'folder', id: parent });

      if (!folder) break;

      if (folder.deletedAt) restored.push({ kind: 'folder', id: folder.id });

      parent = parentOf(runtime, folder);
    }
  }

  const all = unique(restored);

  for (const kind of activeKinds(runtime)) {
    await assertAllowed(runtime, req, kind, 'update', byKind(all, kind));
  }

  for (const kind of activeKinds(runtime)) {
    await writeEach(req, collectionOf(runtime, kind), byKind(all, kind), { deletedAt: null });
  }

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

function transactional(
  path: string,
  run: (req: FrogBotRequest, body: Record<string, unknown>) => Promise<Record<string, unknown>>,
): Endpoint {
  return {
    path,
    method: 'post',
    handler: async (req) => {
      const payloadReq = toPayloadRequest(req);
      let started = false;

      try {
        requireUser(req);

        const body = await readBody(req);

        started = await initTransaction(payloadReq);

        const result = await run(req, body);

        if (started) await commitTransaction(payloadReq);

        return Response.json(result);
      } catch (error) {
        if (started) await killTransaction(payloadReq);

        return failure(req, error);
      }
    },
  };
}

/**
 * `POST /api/drive/purge`: `mode: 'trash'` moves `items` (or one `folder`) to the trash, each
 * folder with everything inside it; `mode: 'delete'` deletes them for good, stored files included.
 * Needs edit access to each item, which reaches everything inside it.
 */
export function purgeEndpoint(runtime: DriveRuntime): Endpoint {
  return transactional('/drive/purge', async (req, body) => {
    const mode = body.mode;

    if (mode !== 'trash' && mode !== 'delete') {
      throw driveError('drive.invalid', '`mode` is trash or delete.');
    }

    const items = itemsOf(body);
    const count =
      mode === 'trash'
        ? await trashItems(runtime, req, items)
        : await deleteItems(runtime, req, items);

    return { mode, count };
  });
}

/** `POST /api/drive/restore`: restores `items` from the trash, as `restoreItems` describes. */
export function restoreEndpoint(runtime: DriveRuntime): Endpoint {
  return transactional('/drive/restore', async (req, body) => ({
    count: await restoreItems(runtime, req, itemsOf(body)),
  }));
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

  const purgeOrder: DriveItem['kind'][] = runtime.artifactsSlug
    ? ['artifact', 'file', 'folder']
    : ['file', 'folder'];

  for (const kind of purgeOrder) {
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
