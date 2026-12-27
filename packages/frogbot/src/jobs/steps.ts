import { type DrizzleAdapter, find } from '@payloadcms/drizzle';
import type { DatabaseAdapter, Job } from 'payload';

import type { JobDatabase } from './drizzle.js';
import { getJobRunContext, type JobRunContext, targetJob } from './run.js';

type UpdateJobs = DatabaseAdapter['updateJobs'];

type StepEntry = NonNullable<Job['log']>[number];

type RecordedSteps = { entries: StepEntry[]; order: number; updatedAt: string };

type JobRows = { log?: { _order: number }[] }[];

type JobRowsArgs = { with?: { log?: object } };

type JobRowsQuery = { findMany(args: JobRowsArgs): Promise<JobRows> };

const recorded = new WeakMap<JobRunContext, Map<string, RecordedSteps>>();

function copyJSON<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyJSON) as T;

  if (typeof value !== 'object' || value === null) return value;

  const copy = { ...value };

  for (const key in copy) {
    if (typeof copy[key] === 'object') copy[key] = copyJSON(copy[key]);
  }

  return copy;
}

function getStepEntry({ data, id, returning }: Parameters<UpdateJobs>[0]): StepEntry | undefined {
  const { log, updatedAt, ...rest } = data;

  if (id !== undefined || returning === false || updatedAt !== null || Object.keys(rest).length) {
    return undefined;
  }

  const entry = log && typeof log === 'object' && '$push' in log ? log.$push : undefined;

  return entry && !Array.isArray(entry) ? (entry as StepEntry) : undefined;
}

async function readJob({
  adapter,
  db,
  id,
  after,
}: {
  adapter: DrizzleAdapter;
  db: JobDatabase;
  id: number | string;
  after?: number;
}): Promise<{ job?: Job; orders: number[] }> {
  const tableName = adapter.tableNameMap.get('payload_jobs')!;
  const { query }: { query: object } = db;
  const native = (query as Record<string, JobRowsQuery>)[tableName];
  let orders: number[] = [];

  const findMany: JobRowsQuery['findMany'] = async (args) => {
    const log = {
      ...args.with?.log,
      where: (
        { _order }: Record<string, unknown>,
        { gt }: { gt: (column: unknown, value: number) => unknown },
      ) => gt(_order, after!),
    };

    const rows = await native.findMany(
      after === undefined ? args : { ...args, with: { ...args.with, log } },
    );

    orders = rows[0]?.log?.map((row) => row._order) ?? [];

    return rows;
  };

  const { docs } = await find.call(
    {
      ...adapter,
      drizzle: Object.create(db, { query: { value: { [tableName]: { findMany } } } }),
      primaryDrizzle: undefined,
    },
    {
      collection: 'payload-jobs',
      joins: false,
      limit: 1,
      pagination: false,
      where: { id: { equals: id } },
    },
  );

  return { job: docs[0] as Job | undefined, orders };
}

/**
 * Records a finished step through Payload's own append and returns the job as Payload would, reading
 * only the log rows this run has not read yet. Returns `undefined` for any other write.
 */
export async function recordStep({
  adapter,
  args,
  getDatabase,
  updateJobs,
}: {
  adapter: DrizzleAdapter;
  args: Parameters<UpdateJobs>[0];
  getDatabase: () => Promise<JobDatabase>;
  updateJobs: UpdateJobs;
}): Promise<Job[] | undefined> {
  const context = getJobRunContext();
  const entry = getStepEntry(args);
  const { id, processingToken } = targetJob(args);

  if (!entry || id === undefined || !processingToken || context?.payload !== adapter.payload) {
    return undefined;
  }

  const db = await getDatabase();
  const leased = await find.call(
    { ...adapter, drizzle: db, primaryDrizzle: undefined },
    {
      collection: 'payload-jobs',
      limit: 1,
      pagination: false,
      select: { updatedAt: true },
      where: args.where,
    },
  );

  if (!leased.docs.length) return [];

  await updateJobs({ id, data: args.data, req: args.req, returning: false });

  const logs = recorded.get(context) ?? new Map<string, RecordedSteps>();
  const key = `${processingToken}:${id}`;
  const held = logs.get(key);
  const isEntry = (row: StepEntry) => row.id === entry.id;
  let earlier = held?.entries ?? [];
  let { job, orders } = await readJob({ adapter, db, id, after: held?.order });

  if (held && (job?.updatedAt !== held.updatedAt || !job.log?.some(isEntry))) {
    earlier = [];
    ({ job, orders } = await readJob({ adapter, db, id }));
  }

  if (!job) return [];

  const rows = job.log ?? [];
  const position = rows.findIndex(isEntry);

  if (position !== -1) {
    recorded.set(context, logs);

    logs.set(key, {
      entries: [...earlier, ...rows.slice(0, position)],
      order: orders[position] - 1,
      updatedAt: job.updatedAt,
    });
  }

  return [{ ...job, log: copyJSON([...earlier, ...rows]) }];
}
