import type { Tool, ToolCtx } from 'frogbot';
import { z } from 'zod';

import { RUNS_SLUG } from './runs.js';
import { checkActiveRuns, startRun } from './start.js';

export const CARD = '@frogbotai/plugin-deep-research/client#DeepResearchCard';

/** The key of the plugin's settings in the config's `custom`. */
export const CUSTOM_KEY = 'plugin-deep-research';

/** What the plugin keeps in the config's `custom`, read by the tools at call time. */
export type DeepResearchSettings = { folder: string; maxActiveRuns: number; users: string };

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

const readInput = z.object({ runId: z.string().min(1) });

/** What `deep_research` returns at once. */
export type DeepResearchStarted = {
  runId: string;
  title: string;
  status: 'queued';
  filesCollection?: string;
};

function isSettings(value: unknown): value is DeepResearchSettings {
  if (!value || typeof value !== 'object') return false;
  const settings = value as Partial<DeepResearchSettings>;

  return (
    typeof settings.folder === 'string' &&
    typeof settings.maxActiveRuns === 'number' &&
    typeof settings.users === 'string'
  );
}

/** The plugin's settings from the config's `custom`, or the error that the plugin isn't installed. */
export function settings(ctx: ToolCtx, slug: string): DeepResearchSettings {
  const own = ctx.req.frogbot.config.custom[CUSTOM_KEY];
  if (!isSettings(own)) throw new Error(`${slug} needs deepResearchPlugin() in plugins.`);

  return own;
}

/**
 * Starts a deep research run as a background job and returns its ID at once. When the run ends, its result in the chat
 * becomes a short note: title, summary, key sources and the report's file. Needs `deepResearchPlugin()` in `plugins`.
 */
export const deepResearch: Tool<typeof startInput, DeepResearchStarted> = {
  slug: 'deep_research',
  label: 'Deep research',
  component: CARD,
  panel: true,
  description:
    "Research a question in depth on the web, in the background, and write a cited markdown report. In a chat the report is saved as a file of the chat, and the person can save it to Files; elsewhere it goes straight to Files. It takes several minutes. Before calling it, ask the person 1 to 3 short questions with the question tool about scope, time period, sources or the angle they care about, unless the request is already specific. Call it right after they answer. Then tell them it's running, that they can keep chatting or close the tab, and that the card shows progress and opens the report beside the chat when it's done. When the run ends, this result becomes its title, a short summary, the key sources and `file`, the report's file pointer; answer from that. Call read_research with the runId when you need the full report.",
  inputSchema: startInput,
  execute: async ({ folder, question, title }, ctx) => {
    const { maxActiveRuns, users } = settings(ctx, 'deep_research');
    const user = ctx.req.user;
    if (user?.collection !== users) {
      throw new Error(`Sign in as a ${users} user to start deep research.`);
    }

    await checkActiveRuns(ctx.req, user.id, maxActiveRuns);

    const target = folder?.trim();
    const inChat = ctx.agent.chatId !== undefined;
    const run = await ctx.req.frogbot.create({
      collection: RUNS_SLUG,
      data: {
        title,
        question,
        ...(target ? { folder: target } : {}),
        user: user.id,
        ...(inChat ? { chat: String(ctx.agent.chatId) } : {}),
        ...(inChat && ctx.agent.toolCallId ? { toolCallId: ctx.agent.toolCallId } : {}),
        status: 'queued',
      },
      overrideAccess: true,
      req: ctx.req,
    });

    await startRun(ctx.req, run.id);

    const files = ctx.req.frogbot.config.files?.slug;

    return {
      runId: String(run.id),
      title,
      status: 'queued',
      ...(files ? { filesCollection: files } : {}),
    };
  },
};

/** Reads a finished deep research report in full, by run ID. Needs `deepResearchPlugin()` in `plugins`. */
export const readResearch: Tool<typeof readInput, Record<string, unknown>> = {
  slug: 'read_research',
  label: 'Read research',
  description:
    'Read a finished deep research report in full, by the runId deep_research returned: its markdown `report`, the sources it cites, and `file`, its file pointer (such as asset:12), which file tools take. Use it only when the person wants the whole report read or quoted; the deep_research result already has its summary and key sources.',
  inputSchema: readInput,
  maxOutput: { bytes: 200_000, lines: 5000 },
  execute: async ({ runId }, ctx) => {
    settings(ctx, 'read_research');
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
    if (run.status !== 'done') {
      throw new Error(
        `Run ${runId} is ${String(run.status)}, not done. The card shows its progress.`,
      );
    }

    return {
      runId,
      title: run.title,
      file: run.file,
      report: run.markdown,
      cited: run.cited ?? [],
    };
  },
};
