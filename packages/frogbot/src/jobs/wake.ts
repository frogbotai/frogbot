import { AsyncLocalStorage } from 'node:async_hooks';

import { _internal_jobSystemGlobals, isWorkerdRuntime, type Payload, type Where } from 'payload';

import { isFrogBotQueue, isFrogBotRunner } from './autoRun.js';
import { createDetached } from './detached.js';
import { onTransactionEnd } from './transactions.js';
import type { JobsRuntime } from './types.js';

type QueueRunner = {
  active: number;
  filling: boolean;
  limit: number;
  tickedAt?: string;
  waiting: boolean;
};

type JobsRunResult = ReturnType<JobsRuntime['run']> extends Promise<infer Result> ? Result : never;

type RunArgs = NonNullable<Parameters<JobsRuntime['run']>[0]>;

const DEFAULT_LIMIT = 10;

const skipsWake = new AsyncLocalStorage<true>();

/**
 * Queues with `queue` and starts nothing, for a caller that runs the job itself with `runByID`. The
 * job then takes no place in its queue's pool. If the caller goes away first, the next tick runs it.
 */
export function withoutWake<T>(queue: () => Promise<T>): Promise<T> {
  return skipsWake.run(true, queue);
}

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
 * the entry's `limit` jobs at once (10 without one), and a finished one makes room for the next until none is left. A queued job
 * starts when its transaction commits. Retries, and jobs a newer one replaces, start only after a
 * tick, so retries stay spaced out and a burst of saves ends in one AI field run. Serverless hosts
 * keep the plain tick: they stop a process between requests, which would strand its jobs until
 * their leases end.
 */
export function installJobsWake({
  payload,
  run,
}: {
  payload: Payload;
  run: (args: RunArgs & { onClaim: (claimed: boolean) => void }) => Promise<JobsRunResult>;
}): void {
  if (isServerless()) return;

  const jobs = payload.jobs as JobsRuntime;
  const { queue, run: runAll } = jobs;

  const detached = createDetached();
  const runners = new Map<string, QueueRunner>();
  let covered: Promise<Map<string | undefined, number>> | undefined;

  const getRunner = (name: string): QueueRunner => {
    const runner = runners.get(name) ?? {
      active: 0,
      filling: false,
      limit: DEFAULT_LIMIT,
      waiting: false,
    };

    runners.set(name, runner);

    return runner;
  };

  const fail = (error: unknown) =>
    payload.logger.error({ err: error, msg: "[frogbot] FrogBot's job runner failed." });

  const runNext = async (name: string, onClaim: (claimed: boolean) => void): Promise<void> => {
    const runner = getRunner(name);
    const ticked = runner.tickedAt ? [{ updatedAt: { less_than: runner.tickedAt } }] : [];
    let ran = false;

    runner.active++;

    try {
      const { noJobsRemaining } = await run({
        limit: 1,
        onClaim,
        overrideAccess: true,
        queue: name,
        silent: { info: true },
        where: { or: [...ticked, startsAtOnce({ payload })] },
      });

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
        runner.active < runner.limit &&
        payload.crons.length &&
        _internal_jobSystemGlobals.shouldAutoRun &&
        ((await payload.config.jobs.shouldAutoRun?.(payload)) ?? true)
      ) {
        runner.waiting = false;

        const claimed = await new Promise<boolean>(
          (resolve) => void detached(() => runNext(name, resolve)),
        );

        runner.waiting ||= claimed;
        if (!runner.waiting) runner.tickedAt = undefined;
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

    return new Map(
      entries
        .filter(isFrogBotRunner)
        .map(({ limit = DEFAULT_LIMIT, queue }) => [queue, limit] as const),
    );
  };

  const wake = async (name: string): Promise<void> => {
    covered ??= getCovered().catch((error: unknown) => {
      covered = undefined;

      throw error;
    });

    const limit = (await covered).get(name);

    if (limit === undefined) return;

    getRunner(name).limit = limit;

    await fill(name);
  };

  const wakeDetached = (name: string) => detached(() => void wake(name).catch(fail));

  jobs.queue = async (args) => {
    const job = await queue(args);
    const { tasks, workflows } = getReplaceable({ payload });

    if (
      skipsWake.getStore() ||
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
      const name = job.queue;

      onTransactionEnd({
        payload,
        run: (committed) => committed && wakeDetached(name),
        transactionID,
      });
    } else {
      wakeDetached(job.queue);
    }

    return job;
  };

  jobs.run = (args) => {
    if (!args?.queue || !isFrogBotRunner(args)) return runAll(args);

    const runner = getRunner(args.queue);

    runner.limit = args.limit ?? DEFAULT_LIMIT;
    runner.tickedAt = new Date().toISOString();

    return fill(args.queue).then<JobsRunResult>(() =>
      Promise.resolve({ remainingJobsFromQueried: 0 }),
    );
  };
}
