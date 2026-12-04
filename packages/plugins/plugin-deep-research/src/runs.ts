import {
  type CollectionAfterReadHook,
  type CollectionConfig,
  type Endpoint,
  frogbotError,
  type Where,
} from 'frogbot';

export const RUNS_SLUG = 'deep-research-runs';
export const TASK_SLUG = 'deep-research';

/** A queued or running run with no update for this long is treated as stopped, such as after a server restart. */
export const STALE_MS = 15 * 60_000;

export const STALE_ERROR =
  'This run stopped responding, probably because the server restarted. Start it again.';

type Viewer = { req: { user?: { id: number | string; collection?: string } | null } };

const own =
  (users: string) =>
  ({ req }: Viewer): Where =>
    req.user?.collection === users ? { user: { equals: req.user.id } } : { id: { exists: false } };

function stale(doc: { status?: unknown; updatedAt?: unknown }, now = Date.now()): boolean {
  if (doc.status !== 'queued' && doc.status !== 'running') return false;
  const updated = typeof doc.updatedAt === 'string' ? Date.parse(doc.updatedAt) : Number.NaN;

  return Number.isFinite(updated) && now - updated > STALE_MS;
}

const failStale: CollectionAfterReadHook = ({ doc, req }) => {
  if (!stale(doc)) return doc;

  void req.frogbot
    .update({
      collection: RUNS_SLUG,
      id: doc.id,
      data: { status: 'failed', error: STALE_ERROR, topics: [] },
      overrideAccess: true,
    })
    .catch(() => undefined);

  return { ...doc, status: 'failed', error: STALE_ERROR, topics: [] };
};

const cancel: Endpoint = {
  method: 'post',
  path: '/:id/cancel',
  handler: async (req) => {
    if (!req.user) throw frogbotError('auth.unauthenticated', 'Sign in to stop a research run.');
    const id = req.routeParams?.id;
    if (typeof id !== 'string' || !id) {
      throw frogbotError('request.invalid', 'The run id is missing.');
    }

    const found = await req.frogbot.find({
      collection: RUNS_SLUG,
      where: { id: { equals: id } },
      limit: 1,
      depth: 0,
      overrideAccess: false,
      req,
    });

    const run = found.docs[0];
    if (!run) {
      throw frogbotError('doc.not-found', `No deep research run "${id}" that you can read.`);
    }

    if (run.status !== 'queued' && run.status !== 'running') {
      return Response.json({ id: run.id, status: run.status });
    }

    await req.frogbot.update({
      collection: RUNS_SLUG,
      id: run.id,
      data: { status: 'cancelled', topics: [] },
      overrideAccess: true,
      req,
    });

    return Response.json({ id: run.id, status: 'cancelled' });
  },
};

/** One deep research run: what was asked, where it is, and the report file once it's written. */
export function runsCollection({
  files,
  users,
}: {
  files: string;
  users: string;
}): CollectionConfig {
  return {
    slug: RUNS_SLUG,
    admin: { hidden: true, useAsTitle: 'title' },
    access: { create: () => false, read: own(users), update: () => false, delete: own(users) },
    endpoints: [cancel],
    hooks: { afterRead: [failStale] },
    fields: [
      { name: 'title', type: 'text', required: true },
      { name: 'question', type: 'textarea', required: true },
      { name: 'folder', type: 'text' },
      { name: 'user', type: 'relationship', relationTo: users, required: true, index: true },
      { name: 'chat', type: 'text', index: true },
      {
        name: 'status',
        type: 'select',
        required: true,
        defaultValue: 'queued',
        index: true,
        options: ['queued', 'running', 'done', 'failed', 'cancelled'],
      },
      { name: 'topics', type: 'json' },
      { name: 'sources', type: 'number', defaultValue: 0 },
      { name: 'failedSearches', type: 'number', defaultValue: 0 },
      { name: 'cited', type: 'json' },
      { name: 'report', type: 'relationship', relationTo: files },
      { name: 'markdown', type: 'textarea' },
      { name: 'error', type: 'text' },
    ],
  };
}
