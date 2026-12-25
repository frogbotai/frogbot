import {
  type CollectionAfterReadHook,
  type CollectionConfig,
  type Endpoint,
  formatPointer,
  frogbotError,
  type FrogBotRequest,
  type Where,
} from 'frogbot';

import { retryNote, settleNote } from './note.js';
import { type FileStore, saveReport } from './report.js';
import { checkActiveRuns, startRun } from './start.js';

export const RUNS_SLUG = 'deep-research-runs';

/** The key of the plugin's settings in the runs collection's `custom`, which the tools read at call time. */
export const CUSTOM_KEY = 'plugin-deep-research';

/** What the plugin keeps in the runs collection's `custom`. */
export type DeepResearchSettings = { folder: string; maxActiveRuns: number; users: string };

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

/** A run at depth 0, or null when it's gone or this request can't read it. */
export async function findRun(
  req: FrogBotRequest,
  id: number | string,
  { overrideAccess }: { overrideAccess: boolean },
) {
  return req.frogbot.findByID({
    collection: RUNS_SLUG,
    id,
    depth: 0,
    disableErrors: true,
    overrideAccess,
    req,
  });
}

async function ownRun(req: FrogBotRequest, action: string) {
  if (!req.user) throw frogbotError('auth.unauthenticated', `Sign in to ${action} a research run.`);
  const id = req.routeParams?.id;
  if (typeof id !== 'string' || !id) {
    throw frogbotError('request.invalid', 'The run id is missing.');
  }

  const run = await findRun(req, id, { overrideAccess: false });
  if (!run) {
    throw frogbotError('doc.not-found', `No deep research run "${id}" that you can read.`);
  }

  return run;
}

function relationID(value: unknown): number | string | undefined {
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'id' in value) {
    const { id } = value;
    if (typeof id === 'number' || typeof id === 'string') return id;
  }

  return undefined;
}

const saving = new Map<string, Promise<unknown>>();

async function copyToFiles(
  req: FrogBotRequest,
  run: Record<string, unknown> & { id: number | string },
  { folder, store }: { folder: string; store: FileStore },
): Promise<number | string> {
  const existing = relationID(run.report);
  if (existing !== undefined) return existing;
  if (run.status !== 'done' || typeof run.markdown !== 'string') {
    throw frogbotError('request.invalid', "The report isn't written yet.");
  }

  const report = await saveReport({
    folder: typeof run.folder === 'string' && run.folder ? run.folder : folder,
    markdown: run.markdown,
    req,
    store,
    title: String(run.title),
  });

  await req.frogbot.update({
    collection: RUNS_SLUG,
    id: run.id,
    data: { report, file: formatPointer({ role: 'file', id: report }) },
    overrideAccess: true,
    req,
  });

  return report;
}

function saveToFiles(settings: { folder: string; store: FileStore }): Endpoint {
  return {
    method: 'post',
    path: '/:id/save',
    handler: async (req) => {
      const key = String((await ownRun(req, 'save')).id);
      const previous = saving.get(key) ?? Promise.resolve();
      const pending = previous
        .catch(() => undefined)
        .then(async () => copyToFiles(req, await ownRun(req, 'save'), settings));

      saving.set(key, pending);

      try {
        const report = await pending;

        return Response.json({ report, file: formatPointer({ role: 'file', id: report }) });
      } finally {
        if (saving.get(key) === pending) saving.delete(key);
      }
    },
  };
}

const cancel: Endpoint = {
  method: 'post',
  path: '/:id/cancel',
  handler: async (req) => {
    const run = await ownRun(req, 'stop');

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

const finish: Endpoint = {
  method: 'post',
  path: '/:id/finish',
  handler: async (req) => {
    const run = await ownRun(req, 'finish');
    if (run.status !== 'queued' && run.status !== 'running') {
      return Response.json({ id: run.id, status: run.status });
    }

    await req.frogbot.update({
      collection: RUNS_SLUG,
      id: run.id,
      data: { finishNow: true },
      overrideAccess: true,
      req,
    });

    return Response.json({ id: run.id, status: run.status });
  },
};

const FRESH = {
  status: 'queued',
  phase: null,
  topics: [],
  recent: [],
  sources: 0,
  failedSearches: 0,
  cutOff: false,
  finishNow: false,
  error: null,
  notePending: false,
};

function retry(maxActiveRuns: number): Endpoint {
  return {
    method: 'post',
    path: '/:id/retry',
    handler: async (req) => {
      const run = await ownRun(req, 'retry');
      if (run.status !== 'failed' && run.status !== 'cancelled') {
        throw frogbotError('request.invalid', 'Only a failed or stopped run can be tried again.');
      }

      const attempt = (typeof run.attempt === 'number' ? run.attempt : 0) + 1;
      const user = relationID(run.user);
      if (user === undefined) throw frogbotError('request.invalid', 'The run has no owner.');

      try {
        await checkActiveRuns(req, user, maxActiveRuns);
      } catch (error) {
        throw frogbotError(
          'request.invalid',
          error instanceof Error ? error.message : String(error),
        );
      }

      await req.frogbot.update({
        collection: RUNS_SLUG,
        id: run.id,
        data: { ...FRESH, attempt },
        overrideAccess: true,
        req,
      });

      await startRun(req, run.id, attempt);

      return Response.json({ id: run.id, status: 'queued' });
    },
  };
}

/**
 * One deep research run: what was asked, where it is, and the report once it's written: `file` is its pointer
 * (`asset:<id>` in the chat it started from, `file:<id>` once it's in Files), and `report` is its copy in the files collection.
 */
export function runsCollection({
  folder,
  maxActiveRuns,
  store,
  users,
}: {
  folder: string;
  maxActiveRuns: number;
  store: FileStore;
  users: string;
}): CollectionConfig {
  return {
    slug: RUNS_SLUG,
    admin: { hidden: true, useAsTitle: 'title' },
    custom: { [CUSTOM_KEY]: { folder, maxActiveRuns, users } satisfies DeepResearchSettings },
    access: { create: () => false, read: own(users), update: () => false, delete: own(users) },
    endpoints: [cancel, finish, retry(maxActiveRuns), saveToFiles({ folder, store })],
    hooks: { afterRead: [failStale, retryNote], afterChange: [settleNote] },
    fields: [
      { name: 'title', type: 'text', required: true },
      { name: 'question', type: 'textarea', required: true },
      { name: 'folder', type: 'text' },
      { name: 'user', type: 'relationship', relationTo: users, required: true, index: true },
      { name: 'chat', type: 'text', index: true },
      { name: 'toolCallId', type: 'text' },
      { name: 'notePending', type: 'checkbox', defaultValue: false },
      {
        name: 'status',
        type: 'select',
        required: true,
        defaultValue: 'queued',
        index: true,
        options: ['queued', 'running', 'done', 'failed', 'cancelled'],
      },
      { name: 'phase', type: 'select', options: ['searching', 'writing'] },
      { name: 'topics', type: 'json' },
      { name: 'recent', type: 'json' },
      { name: 'finishNow', type: 'checkbox', defaultValue: false },
      { name: 'attempt', type: 'number', defaultValue: 0 },
      { name: 'sources', type: 'number', defaultValue: 0 },
      { name: 'failedSearches', type: 'number', defaultValue: 0 },
      { name: 'cutOff', type: 'checkbox', defaultValue: false },
      { name: 'cited', type: 'json' },
      { name: 'file', type: 'text' },
      { name: 'report', type: 'relationship', relationTo: store.files },
      { name: 'markdown', type: 'textarea' },
      { name: 'summary', type: 'textarea' },
      { name: 'error', type: 'text' },
    ],
  };
}
