import { Cron } from 'croner';

/** Checks a cron expression, naming `label` (such as `Trigger 'x' in agent 'y'`) on failure. */
export function assertCron(cron: string, label: string): string {
  try {
    new Cron(cron);
  } catch {
    throw new Error(`[frogbot] ${label} has an invalid cron expression: '${cron}'.`);
  }

  return cron;
}
