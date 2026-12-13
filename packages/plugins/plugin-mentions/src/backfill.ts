import { type Endpoint, type FrogBotConfig, frogbotError, type FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import { mentionsError } from './errors.js';
import { originOf } from './indexing/hooks.js';
import { scanDocument } from './indexing/scan.js';
import { syncRows } from './indexing/sync.js';
import type { MentionsConfig } from './types.js';

type Task = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

const BACKFILL_TASK = 'mentionsBackfill';

const JOBS = 'payload-jobs';

/** Where the plugin stores its config in the app config's `custom`. */
export const mentionsCustomKey = 'plugin-mentions';

const PAGE = 100;

/** The plugin's config from the request's app config. */
export function mentionsConfig(req: FrogBotRequest): MentionsConfig {
  const custom = toPayloadRequest(req).payload.config.custom as Record<string, unknown> | undefined;

  return custom?.[mentionsCustomKey] as MentionsConfig;
}

type Doc = Record<string, unknown> & { id: number | string };

function trashedSources(req: FrogBotRequest) {
  const known = new Map<string, Promise<boolean>>();

  return (source: { relationTo: string; value: number | string }): Promise<boolean> => {
    const key = `${source.relationTo}:${String(source.value)}`;
    const cached = known.get(key);

    if (cached) return cached;

    const read = req.frogbot
      .findByID({
        collection: source.relationTo,
        depth: 0,
        disableErrors: true,
        id: source.value,
        overrideAccess: true,
        req,
        select: { deletedAt: true },
        trash: true,
      })
      .then((doc) => Boolean((doc as Doc | null)?.deletedAt));

    known.set(key, read);

    return read;
  };
}

async function backfill(req: FrogBotRequest): Promise<{ indexed: number }> {
  const config = mentionsConfig(req);
  const payload = toPayloadRequest(req).payload;
  const locale = payload.config.localization ? 'all' : null;
  const slugs = [...config.sources, ...(config.commentsSlug ? [config.commentsSlug] : [])];
  const isTrashed = trashedSources(req);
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
        trash: true,
      });

      for (const doc of result.docs as Doc[]) {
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
          trashed:
            origin.comment === undefined ? Boolean(doc.deletedAt) : await isTrashed(origin.source),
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

async function openJobs(req: FrogBotRequest): Promise<Doc[]> {
  const { docs } = await req.frogbot.find({
    collection: JOBS,
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    select: {},
    sort: ['createdAt', 'id'],
    where: {
      and: [
        { taskSlug: { equals: BACKFILL_TASK } },
        { completedAt: { exists: false } },
        { hasError: { not_equals: true } },
      ],
    },
  });

  return docs;
}

async function allowed(req: FrogBotRequest, slug: string, action: 'delete' | 'update') {
  const payloadReq = toPayloadRequest(req);
  const access = payloadReq.payload.collections[slug]?.config.access[action];

  if (!access) return false;

  return (await access({ req: payloadReq } as Parameters<typeof access>[0])) === true;
}

/**
 * `POST /api/<mentions>/backfill`: queues the backfill and starts it at once. Needs the mentions
 * collection's own `update` and `delete` access, as Payload's search reindex does. Refused with a
 * 409 while another backfill is queued or running.
 */
export function backfillEndpoint(): Endpoint {
  return {
    method: 'post',
    path: '/backfill',
    handler: async (req) => {
      if (!req.user) throw frogbotError('auth.unauthenticated');

      const slug = mentionsConfig(req).slug;

      if (!(await allowed(req, slug, 'update')) || !(await allowed(req, slug, 'delete'))) {
        throw frogbotError('auth.forbidden', {
          detail: 'Indexing existing mentions needs update and delete access to mentions.',
        });
      }

      if ((await openJobs(req)).length) throw mentionsError('mentions.backfill-running');

      const job = await req.frogbot.jobs.queue({
        input: {},
        overrideAccess: true,
        req,
        task: BACKFILL_TASK,
      });

      const [first] = await openJobs(req);

      if (first && String(first.id) !== String(job.id)) {
        await req.frogbot.delete({ collection: JOBS, id: job.id, overrideAccess: true, req });

        throw mentionsError('mentions.backfill-running');
      }

      void req.frogbot.jobs
        .runByID({ id: job.id, overrideAccess: true })
        .catch((error: unknown) =>
          req.frogbot.logger.error({ err: error }, '[plugin-mentions] The backfill did not run.'),
        );

      return Response.json({ job: job.id }, { status: 202 });
    },
  };
}
