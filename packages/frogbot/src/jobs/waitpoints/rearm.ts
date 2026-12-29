import type { Job, Payload, PayloadRequest } from 'payload';

import { compareAndSet } from '../../database/compareAndSet.js';
import { type JobLogDatabase, jobLogOperations } from '../log.js';
import { getJobRunContext, targetJob } from '../run.js';

/** Puts a workflow paused at `waitFor` back to sleep on its own row, where Payload would complete and delete it. */
export function rearmPausedJobs({ payload }: { payload: Payload }): void {
  const nativeUpdateJobs = payload.db.updateJobs.bind(payload.db);
  const nativeDeleteMany = payload.db.deleteMany.bind(payload.db);

  payload.db.updateJobs = async (args) => {
    const context = getJobRunContext();
    const target = targetJob(args);
    const rearm =
      context?.payload === payload && target.id !== undefined
        ? context.rearm.get(target.id)
        : undefined;

    if (!rearm || !args.data.completedAt) return nativeUpdateJobs(args);

    const id = target.id!;
    const req = { ...args.req, payload } as PayloadRequest;
    const operations = (payload.db as JobLogDatabase)[jobLogOperations];

    if (!operations) throw new Error('FrogBot workflow waits require job log operations.');

    const rearmed = await compareAndSet({
      req,
      collection: 'payload-jobs',
      where: {
        and: [
          { id: { equals: id } },
          ...(target.processingToken
            ? [{ processingToken: { equals: target.processingToken } }]
            : []),
          { completedAt: { exists: false } },
          { hasError: { not_equals: true } },
        ],
      },
      data: {
        completedAt: null,
        hasError: false,
        error: null,
        totalTried: 0,
        processingToken: null,
        processingUntil: null,
        waitUntil: rearm.waitUntil,
        waitpoint: rearm.waitpoint,
      },
    });

    if (!rearmed) {
      context!.rearm.delete(id);

      return nativeUpdateJobs(args);
    }

    await operations.prune({ id, keep: (rearm.log ?? []).map((entry) => entry.id), req });

    if (args.returning === false) return null;

    const result = await payload.db.find({
      collection: 'payload-jobs',
      where: { id: { equals: id } },
      limit: 1,
      pagination: false,
      req: args.req,
    });

    return result.docs as Job[];
  };

  payload.db.deleteMany = async (args) => {
    const context = getJobRunContext();
    const idFilter = args.where?.id;
    const ids = idFilter && !Array.isArray(idFilter) ? idFilter.in : undefined;

    if (
      args.collection !== 'payload-jobs' ||
      context?.payload !== payload ||
      !context.rearm.size ||
      !Array.isArray(ids)
    ) {
      return nativeDeleteMany(args);
    }

    const completed = ids.filter((id) => !context.rearm.has(id));

    if (!completed.length) return;

    return nativeDeleteMany({
      ...args,
      where: { ...args.where, id: { ...idFilter, in: completed } },
    });
  };
}
