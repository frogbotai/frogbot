import { FROGBOT_QUEUE } from './autoRun.js';
import type { TaskConfig } from './types.js';

/** How long to keep a collection's records. `cron` says when to delete older ones. Default: midnight daily. */
export type Retention = { days: number; cron?: string };

export type RetentionTaskProps = {
  collection: string;
  /** The date field that says how old a record is. */
  dateField: string;
  retention: Retention;
};

/** A scheduled task that deletes a collection's records once `dateField` is older than `retention.days`. */
export function retentionTask({
  collection,
  dateField,
  retention,
}: RetentionTaskProps): TaskConfig<{ input: object; output: object }> {
  const { days, cron = '0 0 * * *' } = retention;

  if (!Number.isInteger(days) || days < 1) {
    throw new Error('[frogbot] retention.days must be a positive integer.');
  }

  return {
    slug: `frogbot-prune-${collection}`,
    interfaceName: `TaskFrogBot-prune-${collection}`,
    schedule: [{ cron, queue: FROGBOT_QUEUE }],
    handler: async ({ req }) => {
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();

      while (true) {
        const { docs } = await req.frogbot.find({
          collection,
          where: { [dateField]: { less_than: cutoff } },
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
          depth: 0,
          overrideAccess: true,
          req,
        });

        if (errors.length) throw new Error(errors[0].message);
      }

      return { output: {} };
    },
  };
}
