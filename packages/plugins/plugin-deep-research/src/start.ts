import type { FrogBotRequest } from 'frogbot';

import { RUNS_SLUG, TASK_SLUG } from './runs.js';

/** Throws when the person already has `max` runs queued or running. */
export async function checkActiveRuns(req: FrogBotRequest, user: number | string, max: number) {
  const active = await req.frogbot.count({
    collection: RUNS_SLUG,
    where: { and: [{ user: { equals: user } }, { status: { in: ['queued', 'running'] } }] },
    overrideAccess: true,
    req,
  });

  if (active.totalDocs >= max) {
    throw new Error(
      `You already have ${active.totalDocs} deep research run${active.totalDocs === 1 ? '' : 's'} going, the most at once. Wait for one to finish, or stop it from its card, then try again.`,
    );
  }
}

/** Queues a run's job and starts it in this process at once, marking the run failed if it can't start. */
export async function startRun(req: FrogBotRequest, run: number | string, attempt = 0) {
  const job = await req.frogbot.jobs.queue({
    task: TASK_SLUG,
    input: { run: String(run), attempt },
    overrideAccess: true,
    req,
  });

  void req.frogbot.jobs
    .runByID({ id: job.id, overrideAccess: true })
    .catch(async (error: unknown) => {
      req.frogbot.logger.error(
        { err: error, run },
        '[plugin-deep-research] The run did not start.',
      );

      await req.frogbot
        .update({
          collection: RUNS_SLUG,
          id: run,
          data: { status: 'failed', error: 'The run could not start. Try again.' },
          overrideAccess: true,
        })
        .catch(() => undefined);
    });
}
