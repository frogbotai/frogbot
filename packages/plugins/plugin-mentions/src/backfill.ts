import { type Endpoint, type FrogBotConfig, frogbotError, type FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import { originOf } from './indexing/hooks.js';
import { scanDocument } from './indexing/scan.js';
import { syncRows } from './indexing/sync.js';
import type { MentionsConfig } from './types.js';

type Task = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

/** The backfill job's task slug. */
export const BACKFILL_TASK = 'mentionsBackfill';

/** Where the plugin stores its config in the app config's `custom`. */
export const mentionsCustomKey = 'plugin-mentions';

const PAGE = 100;

/** The plugin's config from the request's app config. */
export function mentionsConfig(req: FrogBotRequest): MentionsConfig {
  const custom = toPayloadRequest(req).payload.config.custom as Record<string, unknown> | undefined;

  return custom?.[mentionsCustomKey] as MentionsConfig;
}

/**
 * Indexes every published record and comment that already has mentions, without notifying anyone
 * or waking an agent. Safe to run again: known chips keep their rows.
 */
export async function backfill(req: FrogBotRequest): Promise<{ indexed: number }> {
  const config = mentionsConfig(req);
  const payload = toPayloadRequest(req).payload;
  const locale = payload.config.localization ? 'all' : null;
  const slugs = [...config.sources, ...(config.commentsSlug ? [config.commentsSlug] : [])];
  let indexed = 0;

  for (const slug of slugs) {
    const collection = payload.collections[slug]?.config;

    if (!collection) continue;

    for (let page = 1; ; page++) {
      const result = await req.frogbot.find({
        collection: slug,
        depth: 0,
        limit: PAGE,
        ...(locale ? { locale: 'all' } : {}),
        overrideAccess: true,
        page,
        req,
        sort: 'id',
      });

      for (const doc of result.docs as (Record<string, unknown> & { id: number | string })[]) {
        if (collection.versions?.drafts && doc._status === 'draft') continue;

        const origin = originOf(config, req, slug, doc);

        if (!origin) continue;

        const data =
          slug === config.commentsSlug
            ? { [String(doc.bodyField)]: doc.body ?? doc[String(doc.bodyField)] }
            : doc;

        await syncRows({
          config,
          origin,
          req,
          scanned: scanDocument({
            blocks: payload.config.blocks,
            data,
            fields: collection.fields,
            locale,
          }),
          scope: { keys: 'all', locale: locale ?? null },
          silent: true,
        });

        indexed++;
      }

      if (!result.hasNextPage) break;
    }
  }

  return { indexed };
}

/** The job behind the list view's "Index existing mentions". */
export function backfillTask(): Task {
  return {
    slug: BACKFILL_TASK,
    retries: 0,
    handler: async ({ req }) => ({ output: await backfill(req) }),
  } as Task;
}

/** `POST /api/<mentions>/backfill`: queues the backfill and starts it at once. Signed-in users only. */
export function backfillEndpoint(): Endpoint {
  return {
    method: 'post',
    path: '/backfill',
    handler: async (req) => {
      if (!req.user) throw frogbotError('auth.unauthenticated');

      const job = await req.frogbot.jobs.queue({
        input: {},
        overrideAccess: true,
        req,
        task: BACKFILL_TASK,
      });

      void req.frogbot.jobs
        .runByID({ id: job.id, overrideAccess: true })
        .catch((error: unknown) =>
          req.frogbot.logger.error({ err: error }, '[plugin-mentions] The backfill did not run.'),
        );

      return Response.json({ job: job.id }, { status: 202 });
    },
  };
}
