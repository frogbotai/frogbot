import type { Job, PayloadRequest, Where } from 'payload';

import { compareAndSet } from '../../database/compareAndSet.js';
import { frogbotError } from '../../errors/catalog.js';
import { runnableNow, unleased } from '../run.js';
import { WAITPOINTS_SLUG } from './collection.js';
import { copyResumeData } from './json.js';
import type { Waitpoint, WaitpointReplay } from './types.js';

type WaitpointHolder = Job & { waitpoint?: WaitpointReplay | null };

async function updateWaitpoint({
  req,
  where,
  data,
}: {
  req: PayloadRequest;
  where: Where;
  data: Partial<Omit<Waitpoint, 'id'>>;
}): Promise<boolean> {
  return compareAndSet({ req, collection: WAITPOINTS_SLUG, where, data });
}

export async function findWaitpoint({
  req,
  ...key
}: { req: PayloadRequest } & ({ token: string } | { jobId: string; name: string })): Promise<
  Waitpoint | undefined
> {
  if ('token' in key && (typeof key.token !== 'string' || !key.token)) return undefined;

  const result = await req.payload.db.find({
    collection: WAITPOINTS_SLUG,
    req,
    limit: 1,
    pagination: false,
    where:
      'token' in key
        ? { token: { equals: key.token } }
        : { and: [{ jobId: { equals: key.jobId } }, { name: { equals: key.name } }] },
  });

  return result.docs[0] as Waitpoint | undefined;
}

export async function createWaitpoint({
  req,
  data,
}: {
  req: PayloadRequest;
  data: Omit<Waitpoint, 'id'>;
}): Promise<Waitpoint> {
  return req.payload.db.create({
    collection: WAITPOINTS_SLUG,
    req,
    data,
  }) as Promise<Waitpoint>;
}

export async function markWaitpointReady({
  req,
  waitpoint,
}: {
  req: PayloadRequest;
  waitpoint: Waitpoint;
}): Promise<void> {
  await updateWaitpoint({
    req,
    where: { and: [{ id: { equals: waitpoint.id } }, { ready: { equals: false } }] },
    data: { ready: true },
  });
}

/** Expires a wait nobody answered in time; an answer that got there first wins. */
export async function expireWaitpoint({
  req,
  waitpoint,
}: {
  req: PayloadRequest;
  waitpoint: Waitpoint;
}): Promise<void> {
  await updateWaitpoint({
    req,
    where: {
      and: [
        { id: { equals: waitpoint.id } },
        { status: { equals: 'pending' } },
        { expiresAt: { less_than_equal: new Date().toISOString() } },
      ],
    },
    data: { status: 'expired' },
  });
}

/** Marks a wait as done, so the sweep stops looking at it. */
export async function closeWaitpoint({
  req,
  waitpoint,
}: {
  req: PayloadRequest;
  waitpoint: Waitpoint;
}): Promise<void> {
  await updateWaitpoint({
    req,
    where: { and: [{ id: { equals: waitpoint.id } }, { dispatched: { equals: false } }] },
    data: { dispatched: true },
  });
}

async function findHolder({
  req,
  waitpoint,
}: {
  req: PayloadRequest;
  waitpoint: Waitpoint;
}): Promise<WaitpointHolder | undefined> {
  if (waitpoint.holder == null) return undefined;

  const result = await req.payload.db.find({
    collection: 'payload-jobs',
    req,
    limit: 1,
    pagination: false,
    where: { id: { equals: waitpoint.holder } },
  });

  return result.docs[0] as WaitpointHolder | undefined;
}

function isLiveHolder(
  row: WaitpointHolder | undefined,
  waitpoint: Waitpoint,
): row is WaitpointHolder {
  return (
    !!row &&
    !row.completedAt &&
    row.hasError !== true &&
    row.waitpoint?.jobId === waitpoint.jobId &&
    !Object.hasOwn(row.waitpoint.results ?? {}, waitpoint.name)
  );
}

async function wakeHolder({
  req,
  waitpoint,
}: {
  req: PayloadRequest;
  waitpoint: Waitpoint;
}): Promise<{ jobId?: number | string; retry?: true }> {
  const row = await findHolder({ req, waitpoint });

  if (!isLiveHolder(row, waitpoint)) return {};

  const now = new Date().toISOString();

  if (
    (row.processingUntil && new Date(row.processingUntil).getTime() > Date.parse(now)) ||
    row.waitpoint?.waiting !== waitpoint.name
  ) {
    return { retry: true };
  }

  const woken = await compareAndSet({
    req,
    collection: 'payload-jobs',
    where: {
      and: [
        { id: { equals: row.id } },
        { 'waitpoint.jobId': { equals: waitpoint.jobId } },
        { 'waitpoint.waiting': { equals: waitpoint.name } },
        unleased(now),
        { completedAt: { exists: false } },
        { hasError: { not_equals: true } },
      ],
    },
    data: { waitUntil: runnableNow() },
  });

  return woken ? { jobId: row.id } : { retry: true };
}

/** Wakes the job paused at a wait that has its answer or has expired. Doing it twice is harmless. */
export async function dispatchWaitpoint({
  req,
  waitpoint,
}: {
  req: PayloadRequest;
  waitpoint: Waitpoint;
}): Promise<{ jobId?: number | string }> {
  if (waitpoint.status === 'pending') await expireWaitpoint({ req, waitpoint });

  const current = await findWaitpoint({ req, token: waitpoint.token });

  if (!current?.ready || current.dispatched || current.status === 'pending') return {};

  const { jobId, retry } = await wakeHolder({ req, waitpoint: current });

  if (!retry) await closeWaitpoint({ req, waitpoint: current });

  return jobId === undefined ? {} : { jobId };
}

export async function resumeWaitpoint({
  req,
  token,
  data,
}: {
  req: PayloadRequest;
  token: string;
  data: unknown;
}): Promise<{ jobId?: number | string }> {
  const value = copyResumeData(data);
  const waitpoint = await findWaitpoint({ req, token });

  if (!waitpoint) {
    throw frogbotError('job.waitpoint-not-found');
  }

  const holder = await findHolder({ req, waitpoint });

  if (!isLiveHolder(holder, waitpoint)) {
    throw frogbotError('job.waitpoint-consumed');
  }

  const now = new Date().toISOString();
  const accepted = await updateWaitpoint({
    req,
    where: {
      and: [
        { id: { equals: waitpoint.id } },
        { kind: { equals: 'resumable' } },
        { status: { equals: 'pending' } },
        { expiresAt: { greater_than: now } },
      ],
    },
    data: { status: 'resumed', data: value },
  });

  if (!accepted) {
    const current = await findWaitpoint({ req, token });
    const expired =
      current?.status === 'expired' ||
      (current?.status === 'pending' && !!current.expiresAt && current.expiresAt <= now);

    throw frogbotError(expired ? 'job.waitpoint-expired' : 'job.waitpoint-consumed');
  }

  if (waitpoint.ready) {
    await dispatchWaitpoint({ req, waitpoint: { ...waitpoint, status: 'resumed', data: value } });
  }

  return { jobId: holder.id };
}

export async function sweepWaitpoints({ req }: { req: PayloadRequest }): Promise<void> {
  const now = new Date().toISOString();
  const failures: unknown[] = [];
  let after: number | string | undefined;

  while (true) {
    const result = await req.payload.db.find({
      collection: WAITPOINTS_SLUG,
      req,
      sort: 'id',
      limit: 100,
      pagination: false,
      where: {
        and: [
          { dispatched: { equals: false } },
          ...(after === undefined ? [] : [{ id: { greater_than: after } }]),
          {
            or: [{ status: { not_equals: 'pending' } }, { expiresAt: { less_than_equal: now } }],
          },
        ],
      },
    });

    for (const doc of result.docs) {
      try {
        await dispatchWaitpoint({ req, waitpoint: doc as Waitpoint });
      } catch (error) {
        failures.push(error);
      }
    }

    if (result.docs.length < 100) break;

    after = result.docs[result.docs.length - 1].id;
  }

  if (failures.length) throw new AggregateError(failures, 'FrogBot waitpoint dispatch failed.');
}
