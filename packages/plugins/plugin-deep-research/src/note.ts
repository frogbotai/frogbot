import type { CollectionAfterChangeHook } from 'frogbot';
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

  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY - 1).trimEnd()}…` : text;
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
  const base = {
    runId: String(run.id),
    title: run.title,
    status: run.status,
    ...(filesCollection ? { filesCollection } : {}),
  };

  if (run.status === 'failed') return { ...base, error: run.error };
  if (run.status !== 'done') return base;

  return {
    ...base,
    summary: typeof run.summary === 'string' ? run.summary : '',
    sources: cited(run.cited),
    file: run.file,
  };
}

/** Rewrites the chat call's result when its run ends, however it ends: the job, Stop on the card, or going stale. */
export const settleNote: CollectionAfterChangeHook = async ({ doc, previousDoc, req }) => {
  if (!ENDED.has(doc.status) || previousDoc?.status === doc.status) return doc;
  if (typeof doc.chat !== 'string' || !doc.chat || typeof doc.toolCallId !== 'string') return doc;
  if (!doc.toolCallId || !req.frogbot.config.chat.enabled) return doc;

  try {
    const updated = await updateToolOutput({
      req,
      chatId: doc.chat,
      toolCallId: doc.toolCallId,
      output: runNote(doc, req.frogbot.config.files?.slug),
    });

    if (!updated) {
      req.frogbot.logger.warn(
        { run: doc.id },
        "[plugin-deep-research] The run's chat result is gone, so it keeps its last state.",
      );
    }
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, run: doc.id },
      "[plugin-deep-research] The run's chat result could not be updated.",
    );
  }

  return doc;
};
