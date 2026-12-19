import { createHttp } from '@frogbotai/piece-http';
import {
  formatPointer,
  type FrogBotRequest,
  type ModelId,
  type PieceAction,
  type TaskConfig,
} from 'frogbot';
import { saveChatAsset } from 'frogbot/tools';

import { reportSummary } from './note.js';
import { fileName, type FileStore, saveReport } from './report.js';
import {
  MAX_PAGE_CHARACTERS,
  research,
  type ResearchProgress,
  RunStopped,
  writeReport,
} from './research.js';
import { RUNS_SLUG, TASK_SLUG } from './runs.js';
import { type SearchResult, searchResults } from './search.js';
import type { DeepResearchSearch } from './types.js';

export type ResearchSettings = {
  allowPrivateNetwork: boolean;
  breadth: number;
  depth: number;
  folder: string;
  maxOutputTokens?: number;
  maxSearches: number;
  model: ModelId;
  search: PieceAction | DeepResearchSearch;
  store: FileStore;
  timeoutMinutes: number;
  users: string;
};

const RESULTS_PER_QUERY = 5;
const RETRY_MS = 1500;

/** Searches with the configured action, retrying a rate-limited search once, and reads each result page. */
export function searcher(settings: ResearchSettings, req: FrogBotRequest) {
  const http = createHttp({ allowPrivateNetwork: settings.allowPrivateNetwork });
  const search = settings.search as DeepResearchSearch;

  const call = (query: string) =>
    search({
      input: { query, count: RESULTS_PER_QUERY, numResults: RESULTS_PER_QUERY },
      req,
      overrideAccess: true,
    });

  return async (query: string): Promise<SearchResult[]> => {
    const output = await call(query).catch(async (error: unknown) => {
      if (!(error instanceof Error) || !/\b429\b/.test(error.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));

      return call(query);
    });

    return Promise.all(
      searchResults(output)
        .slice(0, RESULTS_PER_QUERY)
        .map(async (result) => {
          try {
            const page = await http.fetchPage({ input: { url: result.url }, req });

            const text = page.content.trim().slice(0, MAX_PAGE_CHARACTERS);

            return text ? { ...result, text } : result;
          } catch {
            return result;
          }
        }),
    );
  };
}

async function saveRun({
  markdown,
  req,
  run,
  settings,
  title,
}: {
  markdown: string;
  req: FrogBotRequest;
  run: Record<string, unknown>;
  settings: ResearchSettings;
  title: string;
}): Promise<{ file: string; report?: number | string }> {
  const chat = req.frogbot.config.chat;
  const chatId = typeof run.chat === 'string' && run.chat ? run.chat : undefined;

  if (chat.enabled && chatId !== undefined) {
    const found = await req.frogbot.find({
      collection: chat.chatsSlug,
      where: { id: { equals: chatId } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    });

    const target = found.docs[0];
    if (target) {
      const asset = await saveChatAsset({
        ctx: {
          req,
          agent: { slug: TASK_SLUG, runId: String(run.id), chatId: target.id },
          overrideAccess: false,
        },
        filename: fileName(title),
        mimeType: 'text/markdown',
        data: Buffer.from(markdown, 'utf8'),
      });

      return { file: asset.pointer };
    }
  }

  const report = await saveReport({
    folder: typeof run.folder === 'string' && run.folder ? run.folder : settings.folder,
    markdown,
    req,
    store: settings.store,
    title,
  });

  return { file: formatPointer({ role: 'file', id: report }), report };
}

/** The job that runs one deep research run and saves its report. */
export function researchTask(settings: ResearchSettings): TaskConfig {
  return {
    slug: TASK_SLUG,
    retries: 0,
    inputSchema: [
      { name: 'run', type: 'text', required: true },
      { name: 'attempt', type: 'number' },
    ],
    handler: async ({ input, req }) => {
      const { attempt = 0, run: id } = input as { attempt?: number; run: string };
      const update = (data: Record<string, unknown>) =>
        req.frogbot.update({ collection: RUNS_SLUG, id, data, overrideAccess: true, req });

      const run = await req.frogbot.findByID({
        collection: RUNS_SLUG,
        id,
        depth: 0,
        overrideAccess: true,
        req,
      });

      if (run.status !== 'queued' && run.status !== 'running') return { output: {} };
      if ((typeof run.attempt === 'number' ? run.attempt : 0) !== attempt) return { output: {} };

      const finishNow = new AbortController();

      const latest = async () => {
        const current = await req.frogbot.find({
          collection: RUNS_SLUG,
          where: { id: { equals: id } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        });

        const doc = current.docs[0];

        return doc && (typeof doc.attempt === 'number' ? doc.attempt : 0) === attempt
          ? doc
          : undefined;
      };

      const stillWanted = async () => {
        const doc = await latest();
        if (doc?.status !== 'running') throw new RunStopped();
        if (doc.finishNow === true && typeof doc.sources === 'number' && doc.sources > 0) {
          finishNow.abort();
        }
      };

      try {
        const owner = run.user as { id: number | string } | number | string;
        const userID = typeof owner === 'object' ? owner.id : owner;
        const user = await req.frogbot.findByID({
          collection: settings.users,
          id: userID,
          depth: 0,
          overrideAccess: true,
          req,
        });

        const asUser = await req.frogbot.createRequest({
          user: { ...user, collection: settings.users },
        });

        await update({
          status: 'running',
          phase: 'searching',
          error: null,
          failedSearches: 0,
          cutOff: false,
        });

        const search = searcher(settings, asUser);
        const loop = {
          req: asUser,
          model: settings.model,
          maxOutputTokens: settings.maxOutputTokens,
          breadth: settings.breadth,
          depth: settings.depth,
          maxSearches: settings.maxSearches,
          signal: AbortSignal.any([
            AbortSignal.timeout(settings.timeoutMinutes * 60_000),
            finishNow.signal,
          ]),
          search: async (query: string) => {
            await stillWanted();

            return search(query);
          },
          onProgress: async ({ failed, recent, sources, topics }: ResearchProgress) => {
            await stillWanted();
            await update({ topics, sources, failedSearches: failed, recent });
          },
        };

        const question = String(run.question);
        const title = String(run.title);
        const found = await research(loop, question);
        if (found.learnings.length === 0) {
          throw new Error(
            found.failed > 0 && found.sources.length === 0
              ? `Every search failed (${found.failed}). Check the search provider, then try again.`
              : 'The searches found nothing to learn from. Try a broader or different question.',
          );
        }

        await stillWanted();
        await update({ phase: 'writing', topics: [], sources: found.sources.length });
        const { markdown, sources, cutOff } = await writeReport(loop, question, title, found);
        await stillWanted();
        const saved = await saveRun({ run, markdown, req: asUser, settings, title });

        await update({
          status: 'done',
          error: null,
          ...saved,
          markdown,
          summary: reportSummary(markdown),
          topics: [],
          cited: sources,
          cutOff,
        });
      } catch (error) {
        if (error instanceof RunStopped) return { output: {} };
        const message = error instanceof Error ? error.message : String(error);
        if ((await latest().catch(() => undefined))?.status !== 'running') return { output: {} };
        await update({ status: 'failed', error: message, topics: [] }).catch(() => undefined);
        req.frogbot.logger.error({ err: error, run: id }, '[plugin-deep-research] The run failed.');
      }

      return { output: {} };
    },
  };
}
