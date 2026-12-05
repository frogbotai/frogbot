import { randomUUID } from 'node:crypto';

import type { DocID, FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { toPayloadRequest, updateColumns } from 'frogbot/internal';

import { forgetPending } from './access.js';
import {
  type DriveLists,
  type DriveRuntime,
  itemLists,
  loadItem,
  parentLists,
  parentOf,
  PENDING_SLUG,
  RECOMPUTE_TASK,
  relationId,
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
  const listsChanged = !(
    sameList(doc.readers, lists.readers) && sameList(doc.editors, lists.editors)
  );

  if (listsChanged) await writeEach(req, slug, [item.id], lists);

  if (mark !== current) await writeEach(req, slug, [item.id], { drivePending: mark });

  if (item.kind === 'file' && (listsChanged || mark !== current)) {
    await syncVersions(runtime, req, item.id, { ...lists, drivePending: mark });
  }
}

/**
 * Copies a file's current lists and pending mark onto every saved version of it, so version reads,
 * which Payload checks against each version's own copy, follow the file's sharing.
 */
export async function syncVersions(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  id: DocID,
  access: DriveLists & { drivePending: string | null },
): Promise<void> {
  const payloadReq = toPayloadRequest(req);
  const { docs } = await req.frogbot.db.findVersions({
    collection: runtime.filesSlug,
    where: { parent: { equals: id } },
    pagination: false,
    req: payloadReq,
  });

  for (const row of docs as { id: DocID; version: Record<string, unknown> }[]) {
    await req.frogbot.db.updateVersion({
      collection: runtime.filesSlug,
      id: row.id,
      versionData: { version: { ...row.version, ...access } },
      req: payloadReq,
      returning: false,
    });
  }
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
  const token = `${folder}:${randomUUID()}`;

  await req.frogbot.create({
    collection: PENDING_SLUG,
    data: {
      folder: String(folder),
      token,
      readers: doc?.readers ?? [],
      editors: doc?.editors ?? [],
    },
    overrideAccess: true,
    req,
  });

  for (const kind of ['folder', 'file'] as const) {
    const ids = levels
      .flat()
      .filter((item) => item.kind === kind)
      .map(({ id }) => id);

    for (const part of chunks(ids)) {
      await updateColumns({
        req,
        collection: collection(runtime, { kind, id: folder }),
        where: { id: { in: part } },
        data: { drivePending: token },
      });
    }
  }

  forgetPending(req);

  await req.frogbot.jobs.queue({
    task: RECOMPUTE_TASK,
    queue: FROGBOT_QUEUE,
    input: { folder: token },
    overrideAccess: true,
    req: toPayloadRequest(req),
  });
}

async function marked(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  token: string,
): Promise<DriveItem[]> {
  const items: DriveItem[] = [];

  for (const kind of ['folder', 'file'] as const) {
    const { docs } = await req.frogbot.find({
      collection: collection(runtime, { kind, id: token }),
      where: { drivePending: { equals: token } },
      select: { drivePending: true },
      depth: 0,
      trash: true,
      limit: CHUNK,
      overrideAccess: true,
      req,
    });

    items.push(...docs.map((doc) => ({ kind, id: (doc as { id: DocID }).id })));
  }

  return items;
}

/**
 * The `drive-recompute` job for one recompute token: recomputes the changed folder's subtree top
 * down, then recomputes, not just clears, anything else still marked with the token, such as an
 * item moved in while the job ran, until nothing carries it. Safe to rerun.
 */
export async function runRecompute(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  token: string,
): Promise<void> {
  const folder = token.includes(':') ? token.slice(0, token.indexOf(':')) : token;
  const root = await loadItem(runtime, req, { kind: 'folder', id: folder });

  if (root) {
    for (const level of await subtree(runtime, req, root.id)) {
      for (const item of level) await recomputeItem(runtime, req, item, token);
    }
  }

  for (let left = await marked(runtime, req, token); left.length > 0;) {
    for (const item of left) await recomputeItem(runtime, req, item, token);

    const next = await marked(runtime, req, token);

    if (next.length > 0 && next.every((item, index) => sameItem(item, left[index]))) {
      for (const item of next) {
        await writeEach(req, collection(runtime, item), [item.id], { drivePending: null });
      }

      break;
    }

    left = next;
  }

  await req.frogbot.delete({
    collection: PENDING_SLUG,
    where: { token: { equals: token } },
    overrideAccess: true,
    req,
  });

  forgetPending(req);
}

function ownerFrom(runtime: DriveRuntime, value: unknown): DocID | null {
  if (typeof value === 'object' && value !== null && 'relationTo' in value) {
    return value.relationTo === runtime.usersSlug && 'value' in value
      ? (relationId(value.value) ?? null)
      : null;
  }

  return relationId(value) ?? null;
}

/**
 * The `drive-backfill` job, run once after adding Drive to collections that already hold docs:
 * gives each ownerless item the user in its `owner` input field, if any, and each unnamed file its
 * filename as its Drive `name`, then recomputes every item's lists from the root folders down.
 * Safe to rerun.
 */
export async function runBackfill(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  ownerField?: string,
): Promise<void> {
  const roots: DriveItem[] = [];

  for (const kind of ['folder', 'file'] as const) {
    const { docs } = await req.frogbot.find({
      collection: collection(runtime, { kind, id: 0 }),
      where: { [runtime.folderField]: { exists: false } },
      select: { [runtime.folderField]: true },
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
      req,
    });

    roots.push(...docs.map((doc) => ({ kind, id: (doc as { id: DocID }).id })));
  }

  const levels = [roots];

  for (const root of roots) {
    if (root.kind === 'folder') levels.push(...(await subtree(runtime, req, root.id)));
  }

  for (const level of levels) {
    for (const item of level) {
      const doc = await loadItem(runtime, req, item);
      const owner =
        ownerField && doc && doc.owner == null ? ownerFrom(runtime, doc[ownerField]) : null;

      const name = item.kind === 'file' && doc && !doc.name ? doc.filename : undefined;

      if (owner !== null) await writeEach(req, collection(runtime, item), [item.id], { owner });

      if (typeof name === 'string') {
        await writeEach(req, collection(runtime, item), [item.id], { name });
      }

      await recomputeItem(runtime, req, item);
    }
  }
}

function sameItem(a: DriveItem, b: DriveItem | undefined): boolean {
  return b !== undefined && a.kind === b.kind && String(a.id) === String(b.id);
}
