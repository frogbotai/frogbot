import type { JobsConfig, KVAdapterResult } from 'payload';

import { DatabaseKVAdapter, kvDatabase } from './adapters/DatabaseKVAdapter.js';

export const KV_CLEANUP_TASK_SLUG = 'frogbot-cleanup-kv';

export function resolveKVCleanupTask<T extends JobsConfig>({
  kv,
  jobs,
}: {
  kv: KVAdapterResult;
  jobs: T;
}): T {
  if (!(kvDatabase in kv) || kv[kvDatabase] !== true) return jobs;

  if (jobs.tasks?.some((task) => task.slug === KV_CLEANUP_TASK_SLUG)) {
    throw new Error(
      `[frogbot] Job task slug '${KV_CLEANUP_TASK_SLUG}' is reserved for KV expiration cleanup.`,
    );
  }

  return {
    ...jobs,
    tasks: [
      ...(jobs.tasks ?? []),
      {
        slug: KV_CLEANUP_TASK_SLUG,
        interfaceName: 'TaskFrogBotCleanupKv',
        schedule: [{ cron: '0 * * * *', queue: 'default' }],
        handler: async ({ req }) => {
          if (!(req.payload.kv instanceof DatabaseKVAdapter)) {
            throw new Error('KV cleanup requires the database KV adapter');
          }

          await req.payload.kv.cleanup();

          return { output: {} };
        },
      },
    ],
  };
}
