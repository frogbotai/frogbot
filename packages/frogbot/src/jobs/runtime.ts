import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import { type Config, createPayloadRequest, type Payload, type PayloadRequest } from 'payload';

import { toPayloadRequest } from '../seams/request.js';
import { trackClaims } from './claims.js';
import { type JobInsertDatabase, jobInsertOperations } from './insert.js';
import { withJobRun } from './run.js';
import { trackTransactions } from './transactions.js';
import type { Jobs, JobsRuntime } from './types.js';
import { resumeWaitpoint } from './waitpoints/operations.js';
import { rearmPausedJobs } from './waitpoints/rearm.js';
import type { WaitpointReplay } from './waitpoints/types.js';
import { installJobsWake } from './wake.js';

type JobQueueSeed = {
  jobId?: string;
  waitpoint?: WaitpointReplay;
};

function inTransaction(session: unknown): boolean {
  return (
    typeof session === 'object' &&
    session !== null &&
    'inTransaction' in session &&
    typeof session.inTransaction === 'function' &&
    session.inTransaction() === true
  );
}

const queueContext = new AsyncLocalStorage<{ payload: Payload; seed: JobQueueSeed } | undefined>();
const runtimes = new WeakMap<Payload, Jobs>();

export function installJobsRuntime({ payload }: { payload: Payload }): Jobs {
  const installed = runtimes.get(payload);

  if (installed) return installed;

  trackTransactions({ payload });
  trackClaims({ payload });
  rearmPausedJobs({ payload });

  const nativeQueue = payload.jobs.queue.bind(payload.jobs);
  const nativeRun = payload.jobs.run.bind(payload.jobs);
  const nativeRunByID = payload.jobs.runByID.bind(payload.jobs);
  const nativeDBCreate = payload.db.create.bind(payload.db);

  payload.db.create = (args) => {
    const context = queueContext.getStore();

    if (args.collection !== 'payload-jobs' || context?.payload !== payload) {
      return nativeDBCreate(args);
    }

    return queueContext.run(undefined, async () => {
      const insert = () =>
        nativeDBCreate({
          ...args,
          data: { ...args.data, ...context.seed },
        });

      const { jobId } = context.seed;

      if (jobId === undefined) return insert();

      const findHolder = async () => {
        const result = await payload.db.find({
          collection: 'payload-jobs',
          where: {
            and: [
              { jobId: { equals: jobId } },
              { completedAt: { exists: false } },
              { hasError: { not_equals: true } },
            ],
          },
          limit: 1,
          pagination: false,
          req: args.req,
        });

        return result.docs[0];
      };

      const holder = await findHolder();

      if (holder) return holder;

      const operations = (payload.db as JobInsertDatabase)[jobInsertOperations];

      for (let attempt = 0; ; attempt++) {
        try {
          return await (operations
            ? operations.insert({ req: args.req as PayloadRequest | undefined, insert })
            : insert());
        } catch (error) {
          const transactionID = await args.req?.transactionID;
          if (
            payload.db.name === 'mongoose' &&
            transactionID &&
            inTransaction(payload.db.sessions?.[transactionID])
          ) {
            throw error;
          }

          const liveHolder = await findHolder();

          if (liveHolder) return liveHolder;

          if (attempt === 3) throw error;
        }
      }
    });
  };

  const jobs = payload.jobs as JobsRuntime;

  jobs.queue = (({ jobId, ...args }) => {
    const seed: JobQueueSeed = {
      ...(jobId === undefined ? {} : { jobId }),
      ...(args.workflow ? { waitpoint: { jobId: randomUUID(), results: {} } } : {}),
    };

    return queueContext.run({ payload, seed }, () => nativeQueue(args));
  }) as JobsRuntime['queue'];

  jobs.resume = async ({ token, data, req }) =>
    resumeWaitpoint({
      token,
      data,
      req: await createPayloadRequest({
        payload,
        req: req && 'frogbot' in req ? toPayloadRequest(req) : req,
      }),
    });

  jobs.run = (args) => withJobRun({ payload, run: () => nativeRun(args) });

  jobs.runByID = (args) => withJobRun({ payload, run: () => nativeRunByID(args) });

  installJobsWake({
    payload,
    run: ({ onClaim, ...args }) => withJobRun({ onClaim, payload, run: () => nativeRun(args) }),
  });

  const publicJobs = jobs as Jobs;

  runtimes.set(payload, publicJobs);

  return publicJobs;
}

export function withJobsRuntime({ adapter }: { adapter: Config['db'] }): Config['db'] {
  return {
    ...adapter,
    init(args) {
      const database = adapter.init(args);

      args.payload.db = database;

      installJobsRuntime({ payload: args.payload });

      return database;
    },
  };
}
