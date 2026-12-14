import type { DocID, FrogBot, FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { toPayloadRequest, updateColumns } from 'frogbot/internal';
import type { Where } from 'payload';

import { ADOPT_TASK, type DriveRuntime, relationId, sharingOf } from './runtime.js';

const PAGE = 500;

const UNSTAMPED: Where = {
  or: [{ driveStamped: { not_equals: true } }, { driveStamped: { exists: false } }],
};

type AdoptCounts = { owned: number; opened: number; named: number };

type CreatedByTarget = string | string[] | undefined;

function uploaderOf(
  runtime: DriveRuntime,
  target: CreatedByTarget,
  createdBy: unknown,
): DocID | undefined {
  if (Array.isArray(target)) {
    if (typeof createdBy !== 'object' || createdBy === null || !('relationTo' in createdBy)) {
      return undefined;
    }

    const { relationTo, value } = createdBy as { relationTo: unknown; value: unknown };

    return relationTo === runtime.usersSlug ? relationId(value) : undefined;
  }

  return target === runtime.usersSlug ? relationId(createdBy) : undefined;
}

function createdByTarget(req: FrogBotRequest, collection: string): CreatedByTarget {
  const field = toPayloadRequest(req).payload.collections[collection]?.config.flattenedFields.find(
    (candidate) => candidate.name === 'createdBy' && candidate.type === 'relationship',
  );

  return field?.type === 'relationship' ? field.relationTo : undefined;
}

async function existingUsers(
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

function fixOf(
  isFile: boolean,
  doc: Record<string, unknown>,
  uploader: DocID | undefined,
): { data: Record<string, unknown>; counts: AdoptCounts } {
  const data: Record<string, unknown> = { driveStamped: true };
  const counts: AdoptCounts = { owned: 0, opened: 0, named: 0 };
  const { viewers, editors, everyone } = sharingOf(doc);

  if (relationId(doc.owner) === undefined) {
    if (uploader !== undefined) {
      data.owner = uploader;
      counts.owned = 1;
    } else if (!everyone && viewers.length === 0 && editors.length === 0) {
      data.everyone = 'view';
      counts.opened = 1;
    }
  }

  const filename = typeof doc.filename === 'string' ? doc.filename.trim() : '';
  const name = typeof doc.name === 'string' ? doc.name.trim() : '';

  if (isFile && !name && filename) {
    data.name = filename;
    counts.named = 1;
  }

  return { data, counts };
}

async function shareVersions(
  req: FrogBotRequest,
  collection: string,
  id: DocID,
  data: Record<string, unknown>,
): Promise<void> {
  const sharing = Object.fromEntries(
    Object.entries(data).filter(([key]) => key === 'owner' || key === 'everyone'),
  );

  if (Object.keys(sharing).length === 0) return;

  const payloadReq = toPayloadRequest(req);
  const { docs } = await req.frogbot.db.findVersions({
    collection,
    where: { parent: { equals: id } },
    pagination: false,
    req: payloadReq,
  });

  for (const row of docs as {
    id: DocID;
    updatedAt: string;
    version: Record<string, unknown>;
  }[]) {
    await req.frogbot.db.updateVersion({
      collection,
      id: row.id,
      versionData: { version: { ...row.version, ...sharing }, updatedAt: row.updatedAt },
      req: payloadReq,
      returning: false,
    });
  }
}

/**
 * Fixes one page of a Drive collection's items that existed before Drive: an owner from `createdBy`
 * when it is one of Drive's users, otherwise view access for everyone signed in, a name from the
 * filename, then the stamp that keeps them out of the next page. Returns whether a page may follow.
 */
export async function adoptPage(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  collection: string,
): Promise<{ more: boolean; counts: AdoptCounts }> {
  const isFile = collection === runtime.filesSlug;
  const target = createdByTarget(req, collection);
  const counts: AdoptCounts = { owned: 0, opened: 0, named: 0 };

  const { docs } = await req.frogbot.find({
    collection,
    where: UNSTAMPED,
    select: {
      owner: true,
      everyone: true,
      viewers: true,
      editors: true,
      ...(isFile ? { name: true, filename: true } : {}),
      ...(target === undefined ? {} : { createdBy: true }),
    },
    sort: 'id',
    limit: PAGE,
    pagination: false,
    depth: 0,
    trash: true,
    overrideAccess: true,
    req,
  });

  const rows = docs as (Record<string, unknown> & { id: DocID })[];
  const uploaders = new Map(
    rows.flatMap((doc) => {
      if (relationId(doc.owner) !== undefined) return [];

      const uploader = uploaderOf(runtime, target, doc.createdBy);

      return uploader === undefined ? [] : [[String(doc.id), uploader] as const];
    }),
  );

  const existing = await existingUsers(runtime, req, [...new Set(uploaders.values())]);

  for (const doc of rows) {
    const uploader = uploaders.get(String(doc.id));
    const fix = fixOf(
      isFile,
      doc,
      uploader !== undefined && existing.has(String(uploader)) ? uploader : undefined,
    );

    await updateColumns({
      req: toPayloadRequest(req),
      collection,
      where: { and: [{ id: { equals: doc.id } }, UNSTAMPED] },
      data: fix.data,
    });

    if (isFile) await shareVersions(req, collection, doc.id, fix.data);

    counts.owned += fix.counts.owned;
    counts.opened += fix.counts.opened;
    counts.named += fix.counts.named;
  }

  return { more: docs.length === PAGE, counts };
}

/** The concurrency key that runs one `drive-adopt` page at a time per collection. */
export function adoptKey(collection: string): string {
  return `${ADOPT_TASK}:${collection}`;
}

/** The `drive-adopt` job for one collection: a page per run, re-queued until none is left. */
export async function runAdopt(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  input: { collection: string; owned?: number; opened?: number; named?: number },
): Promise<void> {
  const { more, counts } = await adoptPage(runtime, req, input.collection);
  const total = {
    owned: (input.owned ?? 0) + counts.owned,
    opened: (input.opened ?? 0) + counts.opened,
    named: (input.named ?? 0) + counts.named,
  };

  if (more) {
    await req.frogbot.jobs.queue({
      task: ADOPT_TASK,
      queue: FROGBOT_QUEUE,
      input: { collection: input.collection, ...total },
      overrideAccess: true,
      req: toPayloadRequest(req),
    });

    return;
  }

  if (total.owned + total.opened + total.named === 0) return;

  req.frogbot.logger.info(
    `[plugin-drive] Adopted the '${input.collection}' items saved before Drive: ${total.owned} got their uploader as owner, ${total.opened} became viewable by everyone signed in, ${total.named} got their filename as name.`,
  );
}

async function adoptPending(frogbot: FrogBot, collection: string): Promise<boolean> {
  const { totalDocs } = await frogbot.count({
    collection: 'payload-jobs',
    where: {
      and: [
        { taskSlug: { equals: ADOPT_TASK } },
        { concurrencyKey: { equals: adoptKey(collection) } },
        { completedAt: { exists: false } },
        { hasError: { not_equals: true } },
      ],
    },
    overrideAccess: true,
  });

  return totalDocs > 0;
}

/**
 * Queues `drive-adopt` for the files and folders collections on boot, without waiting for it. A
 * collection whose fill is still under way keeps its run, so its log line counts every page.
 */
export async function queueAdopt(runtime: DriveRuntime, frogbot: FrogBot): Promise<void> {
  for (const collection of [runtime.foldersSlug, runtime.filesSlug]) {
    await adoptPending(frogbot, collection)
      .then((pending) =>
        pending
          ? undefined
          : frogbot.jobs.queue({
              task: ADOPT_TASK,
              queue: FROGBOT_QUEUE,
              input: { collection },
              overrideAccess: true,
            }),
      )
      .catch((error: unknown) =>
        frogbot.logger.warn(
          `[plugin-drive] Could not queue adopting the '${collection}' items saved before Drive: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
  }
}
