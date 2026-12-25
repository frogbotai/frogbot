import { CronPattern } from 'croner';

export type JobsRunOptions = {
  cron: string;
  limit: number;
  queue?: string;
  allQueues: boolean;
  handleSchedules: boolean;
};

export function parseJobsRunOptions(args: string[]): JobsRunOptions {
  const options: JobsRunOptions = {
    cron: '* * * * *',
    limit: 10,
    queue: 'default',
    allQueues: false,
    handleSchedules: false,
  };

  const seen = new Set<string>();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const separator = arg.indexOf('=');
    const name = separator < 0 ? arg : arg.slice(0, separator);

    if (seen.has(name)) throw new Error(`Duplicate option: ${name}`);

    seen.add(name);

    if (['--all-queues', '--handle-schedules'].includes(name)) {
      if (separator >= 0) throw new Error(`${name} does not accept a value.`);

      if (name === '--all-queues') options.allQueues = true;

      if (name === '--handle-schedules') options.handleSchedules = true;

      continue;
    }

    if (!['--cron', '--limit', '--queue'].includes(name)) {
      throw new Error(`Unknown option: ${arg}`);
    }

    const value = separator < 0 ? args[++i] : arg.slice(separator + 1);

    if (!value?.trim() || value.startsWith('--')) {
      throw new Error(`${name} requires a value.`);
    }

    if (name === '--cron') options.cron = value;

    if (name === '--queue') options.queue = value;

    if (name === '--limit') {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error('--limit must be a nonnegative safe integer.');
      }

      options.limit = Number(value);
    }
  }

  if (options.allQueues && seen.has('--queue')) {
    throw new Error('--queue and --all-queues are mutually exclusive.');
  }

  if (options.allQueues) delete options.queue;

  try {
    new CronPattern(options.cron);
  } catch (cause) {
    throw new Error(`Invalid --cron expression: ${options.cron}`, { cause });
  }

  return options;
}
