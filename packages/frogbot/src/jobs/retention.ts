import type { DocID } from '../collections/config/types.js';
import { FROGBOT_QUEUE } from './autoRun.js';
import type { TaskConfig } from './types.js';

const MAX_DAYS = 36_500;

/** How long to keep a collection's records. `cron` says when to delete older ones. Default: midnight daily. */
export type Retention = { days: number; cron?: string };

export type RetentionTaskProps = {
  collection: string;
  /** The date field that says how old a record is. */
  dateField: string;
  retention: Retention;
};

/**
 * A scheduled task that deletes a collection's records, in the trash or not, once `dateField` is
 * older than `retention.days`. A record that can't be deleted stays, and fails the run at its end.
 */
export function retentionTask({
  collection,
  dateField,
  retention,
}: RetentionTaskProps): TaskConfig<{ input: object; output: object }> {
  const { days, cron = '0 0 * * *' } = retention;

  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new Error(`[frogbot] retention.days must be a whole number from 1 to ${MAX_DAYS}.`);
  }

  return {
    slug: `frogbot-prune-${collection}`,
    interfaceName: `TaskFrogBot-prune-${collection}`,
    schedule: [{ cron, queue: FROGBOT_QUEUE }],
    handler: async ({ req }) => {
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      const failed: DocID[] = [];
      let reason: string | undefined;

      while (true) {
        const { docs } = await req.frogbot.find({
          collection,
          where: { [dateField]: { less_than: cutoff }, id: { not_in: failed } },
          trash: true,
          limit: 100,
          sort: dateField,
          depth: 0,
          overrideAccess: true,
          req,
        });

        if (!docs.length) break;

        const { errors } = await req.frogbot.delete({
          collection,
          where: { id: { in: docs.map(({ id }) => id) } },
          trash: true,
          depth: 0,
          overrideAccess: true,
          req,
        });

        failed.push(...errors.map(({ id }) => id));
        reason ??= errors[0]?.message;
      }

      if (failed.length) {
        throw new Error(
          `[frogbot] Could not delete ${failed.length} old ${collection} records: ${reason}`,
        );
      }

      return { output: {} };
    },
  };
}
