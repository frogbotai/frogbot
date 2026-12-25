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
 * older than `retention.days`. What a batch leaves behind is tried again one record at a time. A record
 * that still can't be deleted stays, and fails the run at its end.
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
      const tried: DocID[] = [];
      let reason = 'a hook left them out';

      const findOld = (except: DocID[]) =>
        req.frogbot.find({
          collection,
          where: { [dateField]: { less_than: cutoff }, id: { not_in: except } },
          trash: true,
          limit: 100,
          sort: dateField,
          depth: 0,
          overrideAccess: true,
          req,
        });

      const remove = async (ids: DocID[]): Promise<DocID[]> => {
        const { docs, errors } = await req.frogbot.delete({
          collection,
          where: { id: { in: ids } },
          trash: true,
          depth: 0,
          overrideAccess: true,
          req,
        });

        if (errors[0]) reason = errors[0].message;

        return docs.map(({ id }) => id);
      };

      while (true) {
        const { docs } = await findOld(tried);
        if (!docs.length) break;

        const ids = docs.map(({ id }) => id);
        const removed = new Set(await remove(ids));

        for (const id of ids.filter((old) => !removed.has(old))) {
          await remove([id]);
          tried.push(id);
        }
      }

      const { totalDocs } = await findOld([]);

      if (totalDocs) {
        throw new Error(
          `[frogbot] Could not delete ${totalDocs} old ${collection} records: ${reason}`,
        );
      }

      return { output: {} };
    },
  };
}
