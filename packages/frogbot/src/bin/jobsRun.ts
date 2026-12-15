import { Cron } from 'croner';
import type { Payload } from 'payload';

import { loadConfig } from '../config/load.js';
import { isFrogBotError } from '../errors/FrogBotError.js';
import type { FrogBot } from '../frogbot.js';
import { toPayloadRequest } from '../seams/request.js';
import { formatCliError } from './formatCliError.js';
import type { JobsRunOptions } from './jobsRunOptions.js';
import { jobsRunUsage, parseJobsRunOptions } from './jobsRunOptions.js';
import { CliError } from './json.js';

/** `frogbot jobs:run`: runs jobs on a cron until SIGINT or SIGTERM, or a failure, which it throws once drained. */
export async function jobsRun(args: string[]): Promise<void> {
  let options: JobsRunOptions;

  try {
    options = parseJobsRunOptions(args);
  } catch (error) {
    console.error(formatCliError(error, 'jobs:run'));
    console.error(jobsRunUsage);

    throw new CliError(formatCliError(error, 'jobs:run'), { exitCode: 2, reported: true });
  }

  if (options.help) {
    console.log(jobsRunUsage);

    return;
  }

  let payload: Payload | undefined;
  let frogbot: FrogBot;

  let cron: Cron | undefined;
  let activeTick: Promise<void> | undefined;

  let stopping = false;
  let failure: Error | undefined;

  let resolveStopped!: () => void;
  const stopped = new Promise<void>((resolve) => {
    resolveStopped = resolve;
  });

  const keepAlive = setInterval(() => undefined, 60_000);

  const stop = () => {
    stopping = true;

    cron?.stop();
    resolveStopped();
  };

  const fail = (error: unknown) => {
    if (isFrogBotError(error)) {
      failure ??= error;
    } else {
      const message = formatCliError(error, 'jobs:run failed');

      console.error(message);
      failure ??= new CliError(message, { code: 'JOBS_FAILED', reported: true });
    }

    stop();
  };

  const tick = () => {
    if (stopping || activeTick) return;

    activeTick = (async () => {
      const req = toPayloadRequest(await frogbot.createRequest());

      if (stopping) return;

      const selection = { allQueues: options.allQueues, queue: options.queue, req };

      if (options.handleSchedules) await frogbot.jobs.handleSchedules(selection);

      if (!stopping && options.limit > 0) {
        await frogbot.jobs.run({ ...selection, limit: options.limit, overrideAccess: true });
      }
    })()
      .catch(fail)
      .finally(() => {
        activeTick = undefined;
      });

    return activeTick;
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    cron = new Cron(options.cron, { paused: true, protect: true, catch: fail }, tick);

    const config = await loadConfig({ cwd: process.cwd() });

    if (!stopping) {
      const payloadConfig = await config._internal.payloadConfig;

      payloadConfig.jobs = { ...payloadConfig.jobs, autoRun: [] };
      // A production worker keeps the app's logger (JSON at LOG_LEVEL by default), so log
      // shippers get one line per entry; elsewhere logs print synchronously and pretty.
      if (process.env.NODE_ENV !== 'production') payloadConfig.logger = 'sync';

      const [{ BasePayload }, { initFrogBotFromPayload }, { seedFrogBotCache }] = await Promise.all(
        [import('payload'), import('../frogbot.js'), import('../getFrogBot.js')],
      );

      if (!stopping) {
        const runtime = new BasePayload();

        payload = runtime;

        await runtime.init({ config: payloadConfig, cron: false, disableOnInit: true });

        if (!stopping) {
          frogbot = await initFrogBotFromPayload(runtime, config, {
            runPayloadOnInit: true,
            startChannelGateway: false,
          });

          seedFrogBotCache(frogbot, config);
        }
      }
    }

    if (!stopping) cron.resume();

    await stopped;
  } catch (error) {
    fail(error);
  } finally {
    stop();

    await activeTick;

    try {
      await payload?.destroy();
    } catch (error) {
      fail(error);
    } finally {
      clearInterval(keepAlive);

      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  }

  if (failure) throw failure;
}
