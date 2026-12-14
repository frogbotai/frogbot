import type { DocID, FrogBot, FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { toPayloadRequest, updateColumns } from 'frogbot/internal';
import type { Where } from 'payload';

import { ADOPT_TASK, type DriveRuntime, relationId } from './runtime.js';

const PAGE = 500;

const UNSTAMPED: Where = {
  or: [{ driveStamped: { not_equals: true } }, { driveStamped: { exists: false } }],
};

type AdoptCounts = { owned: number; opened: number; named: number };

function uploaderOf(runtime: DriveRuntime, createdBy: unknown): DocID | undefined {
  if (typeof createdBy === 'object' && createdBy !== null && 'relationTo' in createdBy) {
    const { relationTo, value } = createdBy as { relationTo: unknown; value: unknown };

    return relationTo === runtime.usersSlug ? relationId(value) : undefined;
  }

  return relationId(createdBy);
}

function hasCreatedBy(req: FrogBotRequest, collection: string): boolean {
  return toPayloadRequest(req).payload.collections[collection]?.config.flattenedFields.some(
    (field) => field.name === 'createdBy' && field.type === 'relationship',
  );
}

function fixOf(
  runtime: DriveRuntime,
  isFile: boolean,
  doc: Record<string, unknown>,
): { data: Record<string, unknown>; counts: AdoptCounts } {
  const data: Record<string, unknown> = { driveStamped: true };
  const counts: AdoptCounts = { owned: 0, opened: 0, named: 0 };

  if (relationId(doc.owner) === undefined) {
    const uploader = uploaderOf(runtime, doc.createdBy);

    if (uploader !== undefined) {
      data.owner = uploader;
      counts.owned = 1;
    } else if (doc.everyone !== 'view' && doc.everyone !== 'edit') {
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

  for (const row of docs as { id: DocID; version: Record<string, unknown> }[]) {
    await req.frogbot.db.updateVersion({
      collection,
      id: row.id,
      versionData: { version: { ...row.version, ...sharing } },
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
  const withCreatedBy = hasCreatedBy(req, collection);
  const counts: AdoptCounts = { owned: 0, opened: 0, named: 0 };

  const { docs } = await req.frogbot.find({
    collection,
    where: UNSTAMPED,
    select: {
      owner: true,
      everyone: true,
      ...(isFile ? { name: true, filename: true } : {}),
      ...(withCreatedBy ? { createdBy: true } : {}),
    },
    sort: 'id',
    limit: PAGE,
    pagination: false,
    depth: 0,
    trash: true,
    overrideAccess: true,
    req,
  });

  for (const doc of docs as (Record<string, unknown> & { id: DocID })[]) {
    const fix = fixOf(runtime, isFile, doc);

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

/** Queues `drive-adopt` for the files and folders collections on boot, without waiting for it. */
export async function queueAdopt(runtime: DriveRuntime, frogbot: FrogBot): Promise<void> {
  for (const collection of [runtime.foldersSlug, runtime.filesSlug]) {
    await frogbot.jobs
      .queue({
        task: ADOPT_TASK,
        queue: FROGBOT_QUEUE,
        input: { collection },
        overrideAccess: true,
      })
      .catch((error: unknown) =>
        frogbot.logger.warn(
          `[plugin-drive] Could not queue adopting the '${collection}' items saved before Drive: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
  }
}
