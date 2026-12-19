import type { DocID, FrogBot, FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { toPayloadRequest, updateColumns } from 'frogbot/internal';
import type { Where } from 'payload';

import { ADOPT_TASK, type DriveRuntime, relationId } from './runtime.js';

const PAGE = 500;

const UNSTAMPED: Where = {
  or: [{ driveStamped: { not_equals: true } }, { driveStamped: { exists: false } }],
};

type AdoptCounts = { owned: number; toFirstUser: number; named: number };

type AuthorTarget = string | string[] | undefined;

type AuthorField = 'createdBy' | 'updatedBy';

const AUTHOR_FIELDS: AuthorField[] = ['createdBy', 'updatedBy'];

function authorOf(runtime: DriveRuntime, target: AuthorTarget, author: unknown): DocID | undefined {
  if (Array.isArray(target)) {
    if (typeof author !== 'object' || author === null || !('relationTo' in author)) {
      return undefined;
    }

    const { relationTo, value } = author as { relationTo: unknown; value: unknown };

    return relationTo === runtime.usersSlug ? relationId(value) : undefined;
  }

  return target === runtime.usersSlug ? relationId(author) : undefined;
}

function authorTargets(
  req: FrogBotRequest,
  collection: string,
): Partial<Record<AuthorField, AuthorTarget>> {
  const fields =
    toPayloadRequest(req).payload.collections[collection]?.config.flattenedFields ?? [];

  return Object.fromEntries(
    AUTHOR_FIELDS.flatMap((name) => {
      const field = fields.find(
        (candidate) => candidate.name === name && candidate.type === 'relationship',
      );

      return field?.type === 'relationship' ? [[name, field.relationTo] as const] : [];
    }),
  );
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

async function firstUser(runtime: DriveRuntime, req: FrogBotRequest): Promise<DocID | undefined> {
  const { docs } = await req.frogbot.find({
    collection: runtime.usersSlug,
    select: {},
    sort: ['createdAt', 'id'],
    limit: 1,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return docs[0]?.id;
}

function fixOf(
  isFile: boolean,
  doc: Record<string, unknown>,
  author: DocID | undefined,
  fallback: DocID,
): { data: Record<string, unknown>; counts: AdoptCounts } {
  const data: Record<string, unknown> = { driveStamped: true };
  const counts: AdoptCounts = { owned: 0, toFirstUser: 0, named: 0 };

  if (relationId(doc.owner) === undefined) {
    data.owner = author ?? fallback;
    counts[author === undefined ? 'toFirstUser' : 'owned'] = 1;
  }

  const filename = typeof doc.filename === 'string' ? doc.filename.trim() : '';
  const name = typeof doc.name === 'string' ? doc.name.trim() : '';

  if (isFile && !name && filename) {
    data.name = filename;
    counts.named = 1;
  }

  return { data, counts };
}

async function ownVersions(
  req: FrogBotRequest,
  collection: string,
  id: DocID,
  owner: unknown,
): Promise<void> {
  if (owner === undefined) return;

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
      versionData: { version: { ...row.version, owner }, updatedAt: row.updatedAt },
      req: payloadReq,
      returning: false,
    });
  }
}

/**
 * Fixes one page of a Drive collection's items that existed before Drive: an owner from
 * `createdBy`, then `updatedBy`, when it is one of Drive's users that still exists, otherwise the
 * app's first user; a name from the filename; then the stamp that keeps them out of the next page.
 * With no user yet, it changes nothing, so a later start fixes them. Returns whether a page may follow.
 */
export async function adoptPage(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  collection: string,
): Promise<{ more: boolean; counts: AdoptCounts }> {
  const isFile = collection === runtime.filesSlug;
  const targets = authorTargets(req, collection);
  const counts: AdoptCounts = { owned: 0, toFirstUser: 0, named: 0 };
  const fallback = await firstUser(runtime, req);

  if (fallback === undefined) return { more: false, counts };

  const { docs } = await req.frogbot.find({
    collection,
    where: UNSTAMPED,
    select: {
      owner: true,
      ...(isFile ? { name: true, filename: true } : {}),
      ...Object.fromEntries(Object.keys(targets).map((name) => [name, true])),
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
  const candidates = new Map(
    rows.map((doc) => [
      String(doc.id),
      relationId(doc.owner) === undefined
        ? AUTHOR_FIELDS.flatMap((name) => authorOf(runtime, targets[name], doc[name]) ?? [])
        : [],
    ]),
  );

  const existing = await existingUsers(runtime, req, [...new Set([...candidates.values()].flat())]);

  for (const doc of rows) {
    const author = candidates.get(String(doc.id))?.find((id) => existing.has(String(id)));
    const fix = fixOf(isFile, doc, author, fallback);

    await updateColumns({
      req: toPayloadRequest(req),
      collection,
      where: { and: [{ id: { equals: doc.id } }, UNSTAMPED] },
      data: fix.data,
    });

    if (isFile) await ownVersions(req, collection, doc.id, fix.data.owner);

    counts.owned += fix.counts.owned;
    counts.toFirstUser += fix.counts.toFirstUser;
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
  input: { collection: string; owned?: number; toFirstUser?: number; named?: number },
): Promise<void> {
  const { more, counts } = await adoptPage(runtime, req, input.collection);
  const total = {
    owned: (input.owned ?? 0) + counts.owned,
    toFirstUser: (input.toFirstUser ?? 0) + counts.toFirstUser,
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

  if (total.owned + total.toFirstUser + total.named === 0) return;

  req.frogbot.logger.info(
    `[plugin-drive] Adopted the '${input.collection}' items saved before Drive: ${total.owned} got their author as owner, ${total.toFirstUser} with no author went to the first user, ${total.named} got their filename as name.`,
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
