import { AsyncLocalStorage } from 'node:async_hooks';

import { isWorkerdRuntime, type Payload, type Where } from 'payload';

import { isFrogBotQueue, isFrogBotRunner } from './autoRun.js';
import { isJobClaim } from './run.js';
import type { JobsRuntime } from './types.js';

type QueueRunner = {
  active: number;
  filling: boolean;
  tickedAt?: string;
  waiting: boolean;
};

type JobsRunResult = ReturnType<JobsRuntime['run']> extends Promise<infer Result> ? Result : never;

const SLOTS = 10;

function isServerless(): boolean {
  const { AWS_LAMBDA_FUNCTION_NAME, K_SERVICE, VERCEL } = process.env;

  return isWorkerdRuntime() || Boolean(AWS_LAMBDA_FUNCTION_NAME || K_SERVICE || VERCEL);
}

function getReplaceable({ payload }: { payload: Payload }) {
  const { tasks = [], workflows = [] } = payload.config.jobs;
  const replaceable = ({ concurrency }: { concurrency?: unknown }) =>
    (concurrency as { supersedes?: boolean } | undefined)?.supersedes === true;

  return {
    tasks: tasks.filter(replaceable).map(({ slug }) => slug),
    workflows: workflows.filter(replaceable).map(({ slug }) => slug),
  };
}

function startsAtOnce({ payload }: { payload: Payload }): Where {
  const { tasks, workflows } = getReplaceable({ payload });

  return {
    and: [
      { totalTried: { equals: 0 } },
      ...tasks.map((slug) => ({ taskSlug: { not_equals: slug } })),
      ...workflows.map((slug) => ({ workflowSlug: { not_equals: slug } })),
    ],
  };
}

/**
 * Turns FrogBot's per-minute runner into a pool per queue, in a process that runs its crons: up to
 * 10 jobs at once, and a finished one makes room for the next until none is left. A queued job
 * starts when its transaction commits. Retries, and jobs a newer one replaces, start only after a
 * tick, so retries stay spaced out and a burst of saves ends in one AI field run. Serverless hosts
 * keep the plain tick: they stop a process between requests, which would strand its jobs until
 * their leases end.
 */
export function installJobsWake({ payload }: { payload: Payload }): void {
  if (isServerless()) return;

  const jobs = payload.jobs as JobsRuntime;
  const { queue, run } = jobs;
  const { commitTransaction, rollbackTransaction, updateJobs } = payload.db;

  const detached = AsyncLocalStorage.snapshot();
  const claims = new AsyncLocalStorage<(claimed: boolean) => void>();
  const runners = new Map<string, QueueRunner>();
  const uncommitted = new Map<number | string, Set<string>>();
  let covered: Promise<Set<string | undefined>> | undefined;

  const getRunner = (name: string): QueueRunner => {
    const runner = runners.get(name) ?? { active: 0, filling: false, waiting: false };

    runners.set(name, runner);

    return runner;
  };

  const fail = (error: unknown) =>
    payload.logger.error({ err: error, msg: "[frogbot] FrogBot's job runner failed." });

  const runNext = async (name: string, onClaim: (claimed: boolean) => void): Promise<void> => {
    const runner = getRunner(name);
    const ticked = runner.tickedAt ? [{ updatedAt: { less_than_equal: runner.tickedAt } }] : [];
    let ran = false;

    runner.active++;

    try {
      const { noJobsRemaining } = await claims.run(onClaim, () =>
        run({
          limit: 1,
          overrideAccess: true,
          queue: name,
          silent: { info: true },
          where: { or: [...ticked, startsAtOnce({ payload })] },
        }),
      );

      ran = !noJobsRemaining;
    } catch (error) {
      fail(error);
    }

    runner.active--;
    onClaim(false);

    if (ran || runner.waiting) await fill(name);
  };

  const fill = async (name: string): Promise<void> => {
    const runner = getRunner(name);

    runner.waiting = true;

    if (runner.filling) return;

    runner.filling = true;

    try {
      while (
        runner.waiting &&
        runner.active < SLOTS &&
        payload.crons.length &&
        ((await payload.config.jobs.shouldAutoRun?.(payload)) ?? true)
      ) {
        runner.waiting = false;

        const claimed = await new Promise<boolean>((resolve) => void runNext(name, resolve));

        runner.waiting ||= claimed;
      }
    } catch (error) {
      fail(error);
    } finally {
      runner.filling = false;
    }
  };

  const getCovered = async () => {
    const { autoRun = [] } = payload.config.jobs;
    const entries = typeof autoRun === 'function' ? await autoRun(payload) : autoRun;

    return new Set(entries.filter(isFrogBotRunner).map((entry) => entry.queue));
  };

  const wake = async (name: string): Promise<void> => {
    covered ??= getCovered();

    if ((await covered).has(name)) await fill(name);
  };

  const wakeDetached = (name: string) => detached(() => void wake(name).catch(fail));

  payload.db.commitTransaction = async (id) => {
    const transactionID = await id;
    const names = uncommitted.get(transactionID) ?? [];

    uncommitted.delete(transactionID);

    await commitTransaction(transactionID);

    for (const name of names) wakeDetached(name);
  };

  payload.db.rollbackTransaction = async (id) => {
    const transactionID = await id;

    uncommitted.delete(transactionID);

    await rollbackTransaction(transactionID);
  };

  payload.db.updateJobs = async (args) => {
    const updated = await updateJobs(args);

    if (isJobClaim(args.data)) claims.getStore()?.(Boolean(updated?.length));

    return updated;
  };

  jobs.queue = async (args) => {
    const job = await queue(args);
    const { tasks, workflows } = getReplaceable({ payload });

    if (
      !payload.crons.length ||
      !job.queue ||
      !isFrogBotQueue(job.queue) ||
      job.waitUntil ||
      tasks.includes(job.taskSlug ?? '') ||
      workflows.includes(job.workflowSlug ?? '')
    ) {
      return job;
    }

    const transactionID = await args.req?.transactionID;

    if (transactionID && payload.db.sessions?.[transactionID]) {
      uncommitted.set(
        transactionID,
        (uncommitted.get(transactionID) ?? new Set<string>()).add(job.queue),
      );
    } else {
      wakeDetached(job.queue);
    }

    return job;
  };

  jobs.run = (args) => {
    if (!args?.queue || !isFrogBotRunner(args)) return run(args);

    getRunner(args.queue).tickedAt = new Date().toISOString();

    return fill(args.queue).then<JobsRunResult>(() =>
      Promise.resolve({ remainingJobsFromQueried: 0 }),
    );
  };
}
