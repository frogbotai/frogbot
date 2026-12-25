import type { JobsConfig, TaskConfig } from 'payload';

import { getFrogBotInstance } from '../instanceRegistry.js';
import { getChannelHost } from './host.js';
import { CHANNEL_QUESTION_UPDATE_TASK_SLUG, CHANNEL_TASK_SLUG } from './queueChannelTask.js';
import type { ChannelTaskInput } from './types.js';

type ChannelTaskIO = {
  input: ChannelTaskInput;
  output: Record<string, never>;
};

const QUESTION_UPDATE_RETRIES = {
  attempts: 10,
  backoff: { type: 'exponential' as const, delay: 5_000 },
};

export function resolveChannelTask<T extends JobsConfig>(jobs: T): T {
  const reserved = jobs.tasks?.find(
    ({ slug }) => slug === CHANNEL_TASK_SLUG || slug === CHANNEL_QUESTION_UPDATE_TASK_SLUG,
  );

  if (reserved) {
    throw new Error(`[frogbot] Job task slug '${reserved.slug}' is reserved for channels.`);
  }

  const handler: TaskConfig<ChannelTaskIO>['handler'] = async ({ input, req }) => {
    const frogbot = getFrogBotInstance(req.payload);

    const host = frogbot ? getChannelHost(frogbot) : undefined;

    if (!host) {
      throw new Error('[frogbot] Channel task requires an initialized channel host.');
    }

    await host.run(input, req.signal ?? undefined);

    return { output: {} };
  };

  const tasks: TaskConfig<ChannelTaskIO>[] = [
    { slug: CHANNEL_TASK_SLUG, interfaceName: 'TaskFrogBotRunChannelMessage', handler },
    {
      slug: CHANNEL_QUESTION_UPDATE_TASK_SLUG,
      interfaceName: 'TaskFrogBotUpdateChannelQuestion',
      handler,
      retries: QUESTION_UPDATE_RETRIES,
    },
  ];

  return { ...jobs, tasks: [...(jobs.tasks ?? []), ...tasks] };
}
