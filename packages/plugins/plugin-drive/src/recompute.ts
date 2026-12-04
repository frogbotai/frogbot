import type { DocID, FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import { forgetPending } from './access.js';
import {
  type DriveRuntime,
  itemLists,
  loadItem,
  parentLists,
  parentOf,
  PENDING_SLUG,
  RECOMPUTE_TASK,
  sameList,
} from './runtime.js';
import type { DriveItem } from './types.js';

const CHUNK = 100;

function chunks<T>(values: T[]): T[][] {
  const out: T[][] = [];

  for (let index = 0; index < values.length; index += CHUNK) {
    out.push(values.slice(index, index + CHUNK));
  }

  return out;
}

async function childIds(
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

    for (const id of folders) seen.add(String(id));

    const level: DriveItem[] = [
      ...folders.map((id) => ({ kind: 'folder' as const, id })),
      ...files.map((id) => ({ kind: 'file' as const, id })),
    ];

    if (level.length > 0) levels.push(level);

    parents = folders;
  }

  return levels;
}

/**
 * Writes the same fields to each row straight to the database, one row at a time. Keep hasMany
 * fields and plain columns in separate calls: the SQL adapters write a mix of both, and every
 * `updateMany`, as an insert that a required column refuses.
 */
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
      req: toPayloadRequest(req),
      returning: false,
    });
  }
}

function collection(runtime: DriveRuntime, { kind }: DriveItem): string {
  return kind === 'folder' ? runtime.foldersSlug : runtime.filesSlug;
}

/**
 * Writes an item's lists from its owner, own grants and current parent, straight to the database,
 * so a recompute never runs hooks or adds a file version. An item under a folder still waiting for
 * its own recompute takes that folder's pending mark; otherwise its mark clears when it names
 * `pending`.
 */
export async function recomputeItem(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  item: DriveItem,
  pending?: string,
): Promise<void> {
  const doc = await loadItem(runtime, req, item);

  if (!doc) return;

  const parent = await parentLists(runtime, req, parentOf(runtime, doc));
  const lists = itemLists({ owner: doc.owner, grants: doc.grants, parent });
  const current = doc.drivePending ?? null;
  const mark = parent?.pending ?? (pending !== undefined && current === pending ? null : current);

  const slug = collection(runtime, item);

  if (!(sameList(doc.readers, lists.readers) && sameList(doc.editors, lists.editors))) {
    await writeEach(req, slug, [item.id], lists);
  }

  if (mark !== current) await writeEach(req, slug, [item.id], { drivePending: mark });
}

/**
 * Recomputes everything inside a folder whose lists changed. Up to `recomputeLimit` items are
 * written in this request, inside its transaction; a bigger subtree is marked pending, hidden from
 * everyone the folder no longer shares with, and recomputed by the `drive-recompute` job.
 */
export async function recomputeBelow(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: DocID,
): Promise<void> {
  const levels = await subtree(runtime, req, folder);
  const total = levels.reduce((sum, level) => sum + level.length, 0);

  if (total === 0) return;

  if (total <= runtime.recomputeLimit) {
    for (const level of levels) {
      for (const item of level) await recomputeItem(runtime, req, item);
    }

    return;
  }

  const doc = await loadItem(runtime, req, { kind: 'folder', id: folder });
  const pending = String(folder);

  await req.frogbot.delete({
    collection: PENDING_SLUG,
    where: { folder: { equals: pending } },
    overrideAccess: true,
    req,
  });

  await req.frogbot.create({
    collection: PENDING_SLUG,
    data: { folder: pending, readers: doc?.readers ?? [] },
    overrideAccess: true,
    req,
  });

  for (const kind of ['folder', 'file'] as const) {
    const ids = levels
      .flat()
      .filter((item) => item.kind === kind)
      .map(({ id }) => id);

    await writeEach(req, collection(runtime, { kind, id: folder }), ids, { drivePending: pending });
  }

  forgetPending(req);

  await req.frogbot.jobs.queue({
    task: RECOMPUTE_TASK,
    queue: FROGBOT_QUEUE,
    input: { folder: pending },
    overrideAccess: true,
    req: toPayloadRequest(req),
  });
}

/** The `drive-recompute` job: recomputes a folder's subtree top down, then lifts its pending mark. */
export async function runRecompute(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  folder: string,
): Promise<void> {
  const root = await loadItem(runtime, req, { kind: 'folder', id: folder });

  if (root) {
    for (const level of await subtree(runtime, req, root.id)) {
      for (const item of level) await recomputeItem(runtime, req, item, folder);
    }
  }

  for (const slug of [runtime.foldersSlug, runtime.filesSlug]) {
    const { docs } = await req.frogbot.find({
      collection: slug,
      where: { drivePending: { equals: folder } },
      select: { drivePending: true },
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
      req,
    });

    await writeEach(
      req,
      slug,
      docs.map((doc) => (doc as { id: DocID }).id),
      { drivePending: null },
    );
  }

  await req.frogbot.delete({
    collection: PENDING_SLUG,
    where: { folder: { equals: folder } },
    overrideAccess: true,
    req,
  });

  forgetPending(req);
}
