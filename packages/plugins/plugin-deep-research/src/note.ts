import type { CollectionAfterChangeHook, CollectionAfterReadHook, FrogBotRequest } from 'frogbot';
import { updateToolOutput } from 'frogbot/tools';

/** The most characters of the report's opening summary the done note keeps. */
export const MAX_SUMMARY = 1500;

/** How many of the cited sources the done note keeps, first cited first. */
export const MAX_NOTE_SOURCES = 5;

const ENDED = new Set(['done', 'failed', 'cancelled']);

/**
 * The report's opening summary: the text between its `# title` line and its first `## ` heading, with citation links
 * shortened to `[n]`, at most `MAX_SUMMARY` characters.
 */
export function reportSummary(markdown: string): string {
  const lines = markdown.split('\n');
  const start = lines[0]?.startsWith('# ') ? 1 : 0;
  const end = lines.findIndex((line, index) => index >= start && line.startsWith('## '));
  const text = lines
    .slice(start, end === -1 ? undefined : end)
    .join('\n')
    .replace(/\[\\\[(\d+)\\\]\]\(<[^>]*>\)/g, '[$1]')
    .trim();

  if (text.length <= MAX_SUMMARY) return text;

  let cut = '';

  for (const char of text) {
    if (cut.length + char.length > MAX_SUMMARY - 1) break;
    cut += char;
  }

  return `${cut.trimEnd()}…`;
}

type Cited = { n: number; title: string; url: string };

function cited(value: unknown): Cited[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter(
      (source): source is Cited =>
        typeof source === 'object' &&
        source !== null &&
        typeof source.n === 'number' &&
        typeof source.url === 'string',
    )
    .slice(0, MAX_NOTE_SOURCES)
    .map(({ n, title, url }) => ({ n, title: typeof title === 'string' ? title : '', url }));
}

/** What a run's `deep_research` result becomes once the run ends: never the full report. */
export function runNote(
  run: Record<string, unknown> & { id: number | string },
  filesCollection?: string,
): Record<string, unknown> {
  const base = { runId: String(run.id), title: run.title, status: run.status };

  if (run.status === 'failed') return { ...base, error: run.error };
  if (run.status !== 'done') return base;

  return {
    ...base,
    ...(filesCollection ? { filesCollection } : {}),
    summary: typeof run.summary === 'string' ? run.summary : '',
    sources: cited(run.cited),
    file: run.file,
  };
}

type Run = Record<string, unknown> & { id: number | string };

function chatCall(doc: Run): { chat: string; toolCallId: string } | undefined {
  if (!ENDED.has(String(doc.status))) return undefined;
  if (typeof doc.chat !== 'string' || !doc.chat) return undefined;
  if (typeof doc.toolCallId !== 'string' || !doc.toolCallId) return undefined;

  return { chat: doc.chat, toolCallId: doc.toolCallId };
}

async function writeNote(
  req: FrogBotRequest,
  doc: Run,
  call: { chat: string; toolCallId: string },
) {
  try {
    return await updateToolOutput({
      req,
      chatId: call.chat,
      toolCallId: call.toolCallId,
      toolName: 'deep_research',
      matches: (output) =>
        typeof output === 'object' &&
        output !== null &&
        'runId' in output &&
        output.runId === String(doc.id),
      output: runNote(doc, req.frogbot.config.files?.slug),
    });
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, run: doc.id },
      "[plugin-deep-research] The run's chat result could not be updated.",
    );

    return false;
  }
}

async function markPending(
  req: FrogBotRequest,
  collection: string,
  doc: Run,
  notePending: boolean,
) {
  try {
    await req.frogbot.update({
      collection,
      id: doc.id,
      data: { notePending },
      overrideAccess: true,
      req,
    });
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, run: doc.id },
      '[plugin-deep-research] The run could not be updated.',
    );
  }
}

/**
 * Rewrites the chat call's result when its run ends, however it ends: the job, Stop in the side panel, or going stale. When the
 * turn hasn't saved the call yet, the run keeps `notePending` and `retryNote` writes the note on a later read.
 */
export const settleNote: CollectionAfterChangeHook = async ({
  collection,
  doc,
  previousDoc,
  req,
}) => {
  const call = chatCall(doc);
  if (!call || previousDoc?.status === doc.status || !req.frogbot.config.chat.enabled) return doc;

  const written = await writeNote(req, doc, call);
  if (written === Boolean(doc.notePending)) await markPending(req, collection.slug, doc, !written);

  return { ...doc, notePending: !written };
};

/** Writes a note that `settleNote` couldn't, once the turn has saved the call. The card reads its run, so this runs soon. */
export const retryNote: CollectionAfterReadHook = async ({ collection, doc, req }) => {
  const call = doc.notePending === true ? chatCall(doc) : undefined;
  if (!call || !req.frogbot.config.chat.enabled) return doc;
  if (!(await writeNote(req, doc, call))) return doc;

  await markPending(req, collection.slug, doc, false);

  return { ...doc, notePending: false };
};
