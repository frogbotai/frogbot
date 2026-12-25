import { parseArgs } from 'node:util';

import { CronPattern } from 'croner';

export type JobsRunOptions = {
  cron: string;
  limit: number;
  queue?: string;
  allQueues: boolean;
  handleSchedules: boolean;
};

export function parseJobsRunOptions(args: string[]): JobsRunOptions {
  const { tokens, values } = parseArgs({
    args,
    tokens: true,
    options: {
      cron: { type: 'string', default: '* * * * *' },
      limit: { type: 'string', default: '10' },
      queue: { type: 'string' },
      'all-queues': { type: 'boolean', default: false },
      'handle-schedules': { type: 'boolean', default: false },
    },
  });

  const {
    cron,
    limit,
    queue,
    'all-queues': allQueues,
    'handle-schedules': handleSchedules,
  } = values;

  const names = tokens.flatMap((token) => (token.kind === 'option' ? [token.name] : []));
  const repeated = names.find((name, index) => names.indexOf(name) < index);

  if (repeated) throw new Error(`Duplicate option: --${repeated}`);

  if (allQueues && queue !== undefined) {
    throw new Error('--queue and --all-queues are mutually exclusive.');
  }

  if (queue !== undefined && !queue.trim()) throw new Error('--queue requires a value.');

  if (!/^\d+$/.test(limit) || !Number.isSafeInteger(Number(limit))) {
    throw new Error('--limit must be a nonnegative safe integer.');
  }

  try {
    new CronPattern(cron);
  } catch (cause) {
    throw new Error(`Invalid --cron expression: ${cron}`, { cause });
  }

  return {
    cron,
    limit: Number(limit),
    queue: allQueues ? undefined : (queue ?? 'default'),
    allQueues,
    handleSchedules,
  };
}
