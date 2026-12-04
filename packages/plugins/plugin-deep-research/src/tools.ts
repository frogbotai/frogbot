import type { FrogBotRequest, Tool } from 'frogbot';
import { z } from 'zod';

import { RUNS_SLUG, TASK_SLUG } from './runs.js';

export const CARD = '@frogbotai/plugin-deep-research/client#DeepResearchCard';

const startInput = z.object({
  question: z
    .string()
    .min(1)
    .describe('The full research question, including every detail and preference the person gave.'),
  title: z.string().min(1).max(120).describe('A clear report title of 4 to 10 words.'),
  folder: z
    .string()
    .max(120)
    .optional()
    .describe('The Files folder to save the report in, only when the person named one.'),
});

const statusInput = z.object({ runId: z.string().min(1) });

/** What `deep_research` returns at once. */
export type DeepResearchStarted = {
  runId: string;
  title: string;
  status: 'queued';
  filesCollection?: string;
};

async function start(req: FrogBotRequest, run: number | string) {
  const job = await req.frogbot.jobs.queue({
    task: TASK_SLUG,
    input: { run: String(run) },
    overrideAccess: true,
    req,
  });

  void req.frogbot.jobs
    .runByID({ id: job.id, overrideAccess: true })
    .catch(async (error: unknown) => {
      req.frogbot.logger.error(
        { err: error, run },
        '[plugin-deep-research] The run did not start.',
      );

      await req.frogbot
        .update({
          collection: RUNS_SLUG,
          id: run,
          data: { status: 'failed', error: 'The run could not start. Try again.' },
          overrideAccess: true,
        })
        .catch(() => undefined);
    });
}

/** Starts a run as a background job and returns its ID at once. */
export function deepResearchTool({
  defaultFolder,
  maxActiveRuns,
  users,
}: {
  defaultFolder: string;
  maxActiveRuns: number;
  users: string;
}): Tool<typeof startInput, DeepResearchStarted> {
  return {
    slug: 'deep_research',
    label: 'Deep research',
    component: CARD,
    panel: true,
    description: `Research a question in depth on the web, in the background, and write a cited markdown report. In a chat the report is saved as a file of the chat, and the person can save it to Files (folder "${defaultFolder}" unless they name another); elsewhere it goes straight to Files. It takes several minutes. Before calling it, ask the person 1 to 3 short questions with the question tool about scope, time period, sources or the angle they care about, unless the request is already specific. Call it right after they answer. Then tell them it's running, that they can keep chatting or close the tab, and that the card shows progress and opens the report beside the chat when it's done. Use deep_research_status to read the report later.`,
    inputSchema: startInput,
    execute: async ({ folder, question, title }, ctx) => {
      const user = ctx.req.user;
      if (user?.collection !== users) {
        throw new Error(`Sign in as a ${users} user to start deep research.`);
      }

      const active = await ctx.req.frogbot.count({
        collection: RUNS_SLUG,
        where: { and: [{ user: { equals: user.id } }, { status: { in: ['queued', 'running'] } }] },
        overrideAccess: true,
        req: ctx.req,
      });

      if (active.totalDocs >= maxActiveRuns) {
        throw new Error(
          `You already have ${active.totalDocs} deep research run${active.totalDocs === 1 ? '' : 's'} going, the most at once. Wait for one to finish, or stop it from its card, then try again.`,
        );
      }

      const target = folder?.trim();
      const run = await ctx.req.frogbot.create({
        collection: RUNS_SLUG,
        data: {
          title,
          question,
          ...(target ? { folder: target } : {}),
          user: user.id,
          ...(ctx.agent.chatId === undefined ? {} : { chat: String(ctx.agent.chatId) }),
          status: 'queued',
        },
        overrideAccess: true,
        req: ctx.req,
      });

      await start(ctx.req, run.id);

      const files = ctx.req.frogbot.config.files?.slug;

      return {
        runId: String(run.id),
        title,
        status: 'queued',
        ...(files ? { filesCollection: files } : {}),
      };
    },
  };
}

/** Reads a run's status and, once it's done, its report. */
export const deepResearchStatusTool: Tool<typeof statusInput, Record<string, unknown>> = {
  slug: 'deep_research_status',
  label: 'Deep research status',
  description:
    "Check a deep research run started with deep_research, by its runId. Once it's done, returns the report's markdown and `file`, its file pointer (such as asset:12), which file tools take, so you can summarize it, answer from it, or pass it on.",
  inputSchema: statusInput,
  maxOutput: { bytes: 200_000, lines: 5000 },
  execute: async ({ runId }, ctx) => {
    const found = await ctx.req.frogbot.find({
      collection: RUNS_SLUG,
      where: { id: { equals: runId } },
      limit: 1,
      depth: 0,
      overrideAccess: ctx.overrideAccess,
      req: ctx.req,
    });

    const run = found.docs[0];
    if (!run) throw new Error(`No deep research run "${runId}" that you can read.`);
    const base = {
      runId,
      title: run.title,
      status: run.status,
      sources: run.sources,
      ...(run.error ? { error: run.error } : {}),
    };

    if (run.status !== 'done') return { ...base, searching: run.topics ?? [] };

    return {
      ...base,
      file: run.file,
      report: run.markdown,
      cited: run.cited ?? [],
    };
  },
};
