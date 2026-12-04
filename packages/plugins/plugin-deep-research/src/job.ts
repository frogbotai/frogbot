import { createHttp } from '@frogbotai/piece-http';
import type { FrogBotRequest, ModelId, PieceAction, TaskConfig } from 'frogbot';

import { type FileStore, saveReport } from './report.js';
import {
  MAX_PAGE_CHARACTERS,
  research,
  type ResearchProgress,
  RunStopped,
  writeReport,
} from './research.js';
import { RUNS_SLUG, TASK_SLUG } from './runs.js';
import { type SearchResult, searchResults } from './search.js';

export type ResearchSettings = {
  allowPrivateNetwork: boolean;
  breadth: number;
  depth: number;
  folder: string;
  maxSearches: number;
  model: ModelId;
  search: PieceAction;
  store: FileStore;
  timeoutMinutes: number;
  users: string;
};

const RESULTS_PER_QUERY = 5;
const RETRY_MS = 1500;

type CallAction = (args: {
  input: Record<string, unknown>;
  req: FrogBotRequest;
  overrideAccess: boolean;
}) => Promise<unknown>;

/** Searches with the configured action, retrying a rate-limited search once, and reads each result page. */
export function searcher(settings: ResearchSettings, req: FrogBotRequest) {
  const http = createHttp({ allowPrivateNetwork: settings.allowPrivateNetwork });
  const search = settings.search as CallAction;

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

/** The job that runs one deep research run and saves its report. */
export function researchTask(settings: ResearchSettings): TaskConfig {
  return {
    slug: TASK_SLUG,
    retries: 0,
    inputSchema: [{ name: 'run', type: 'text', required: true }],
    handler: async ({ input, req }) => {
      const id = (input as { run: string }).run;
      const update = (data: Record<string, unknown>) =>
        req.frogbot.update({ collection: RUNS_SLUG, id, data, overrideAccess: true, req });

      const run = await req.frogbot.findByID({
        collection: RUNS_SLUG,
        id,
        depth: 0,
        overrideAccess: true,
        req,
      });

      if (run.status === 'done' || run.status === 'cancelled') return { output: {} };

      const stillWanted = async () => {
        const current = await req.frogbot.find({
          collection: RUNS_SLUG,
          where: { id: { equals: id } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        });

        if (current.docs[0]?.status !== 'running') throw new RunStopped();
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

        await update({ status: 'running', error: null, failedSearches: 0 });
        const search = searcher(settings, asUser);
        const loop = {
          req: asUser,
          model: settings.model,
          breadth: settings.breadth,
          depth: settings.depth,
          maxSearches: settings.maxSearches,
          signal: AbortSignal.timeout(settings.timeoutMinutes * 60_000),
          search: async (query: string) => {
            await stillWanted();

            return search(query);
          },
          onProgress: async ({ failed, sources, topics }: ResearchProgress) => {
            await stillWanted();
            await update({ topics, sources, failedSearches: failed });
          },
        };

        const question = String(run.question);
        const title = String(run.title);
        const found = await research(loop, question);
        if (found.learnings.length === 0) {
          throw new Error(
            'The searches found nothing to learn from. Try a broader or different question.',
          );
        }

        await stillWanted();
        await update({ topics: ['Writing the report'], sources: found.sources.length });
        const { markdown, sources } = await writeReport(loop, question, title, found);
        await stillWanted();
        const report = await saveReport({
          folder: typeof run.folder === 'string' && run.folder ? run.folder : settings.folder,
          markdown,
          req: asUser,
          store: settings.store,
          title,
        });

        await update({ status: 'done', report, markdown, topics: [], cited: sources });
      } catch (error) {
        if (error instanceof RunStopped) return { output: {} };
        const message = error instanceof Error ? error.message : String(error);
        await update({ status: 'failed', error: message, topics: [] }).catch(() => undefined);
        req.frogbot.logger.error({ err: error, run: id }, '[plugin-deep-research] The run failed.');
      }

      return { output: {} };
    },
  };
}
