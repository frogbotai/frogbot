import type { ChatDetail } from '@frogbotai/protocol';
import { getToolName, isToolUIPart, type UIMessage } from 'ai';

import { commandFailure } from './command-failure.js';
import type { ToolPartValue } from './tool-registry.js';

type Part = UIMessage['parts'][number];

/** Adjacent tool and thinking parts with no text between them, folded into one line. */
export type PartRun = {
  /** The index of the run's first part. */
  start: number;
  /** The index of the run's last part. */
  end: number;
  calls: ToolPartValue[];
};

const SKIPPED = new Set(['step-start', 'source-url', 'source-document', 'data-mention', 'custom']);

const MAX_GROUPS = 3;

const MAX_LENGTH = 200;

const OWN_ROW_STATES = new Set(['output-error', 'output-denied']);

/** Whether a tool call renders as its own row whatever the tool: failed, denied or awaiting approval. */
export function hasOwnRow(part: ToolPartValue): boolean {
  return (
    OWN_ROW_STATES.has(part.state) ||
    commandFailure(part) !== undefined ||
    (part.state === 'approval-requested' && part.approval.isAutomatic !== true)
  );
}

/**
 * Whether a part neither joins nor ends a run, as on the server: step starts, sources, mentions,
 * provider custom parts, and text or finished thinking with nothing but whitespace.
 */
export function isSkippedPart(part: Part): boolean {
  return (
    SKIPPED.has(part.type) ||
    (part.type === 'text' && !part.text.trim()) ||
    (part.type === 'reasoning' && part.state !== 'streaming' && !part.text.trim())
  );
}

function midSentence(label: string): string {
  return /^\p{Lu}\p{Ll}*(?:\s|$)/u.test(label)
    ? label.charAt(0).toLowerCase() + label.slice(1)
    : label;
}

function distinctCalls(pile: readonly ToolPartValue[]): number {
  return new Set(pile.map(({ input }) => JSON.stringify(input ?? null))).size;
}

function clip(text: string): string {
  if (text.length <= MAX_LENGTH) return text;

  const cut = text.slice(0, MAX_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);

  return `${last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut}…`;
}

/**
 * Splits parts into runs the way the server does: tool and reasoning parts join, text, files and
 * data parts end a run, and so does a tool call for which `ownRow` is true.
 */
export function partRuns({
  parts,
  ownRow,
}: {
  parts: readonly Part[];
  ownRow: (part: ToolPartValue) => boolean;
}): PartRun[] {
  const runs: PartRun[] = [];
  let current: PartRun | undefined;

  parts.forEach((part, index) => {
    if (isSkippedPart(part)) return;

    const tool = isToolUIPart(part) ? part : undefined;

    if (part.type !== 'reasoning' && (!tool || ownRow(tool))) {
      current = undefined;

      return;
    }

    if (!current) {
      current = { start: index, end: index, calls: [] };
      runs.push(current);
    }

    current.end = index;

    if (tool) current.calls.push(tool);
  });

  return runs;
}

/** The key the server sends a run's summary under. */
export function runKey(calls: readonly ToolPartValue[]): string | undefined {
  return calls.length > 0 ? `${calls[0].toolCallId}+${calls.length}` : undefined;
}

/**
 * A run's line when the server sent no summary, worded as the server words a tool without a
 * `summary`: `used <label>` and its number of distinct calls, in the order each tool first ran, at
 * most three tools, then "and N more steps".
 */
export function fallbackSummary({
  calls,
  toolLabels,
}: {
  calls: readonly ToolPartValue[];
  toolLabels?: Readonly<Record<string, string>>;
}): string {
  const piles = new Map<string, ToolPartValue[]>();

  for (const call of calls) {
    const name = getToolName(call);

    piles.set(name, [...(piles.get(name) ?? []), call]);
  }

  const groups = [...piles];

  const shown = groups.slice(0, MAX_GROUPS).map(([name, pile], index) => {
    const label = midSentence(toolLabels?.[name] ?? name);
    const count = distinctCalls(pile);
    const words = clip(count > 1 ? `used ${label} ×${count}` : `used ${label}`);

    return index === 0 ? words : words.charAt(0).toLowerCase() + words.slice(1);
  });

  const more = groups.slice(MAX_GROUPS).reduce((total, [, pile]) => total + distinctCalls(pile), 0);
  const text = `${shown.join(', ')}${more ? `, and ${more} more ${more === 1 ? 'step' : 'steps'}` : ''}`;

  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The level a chat shows: the person's saved pick, else `<Chat detail>`, else
 * `<ChatProvider detail>`, else the agent's `chat.detail`, else `normal`.
 */
export function resolveChatDetail({
  saved,
  detail,
  providerDetail,
  agentDefault,
}: {
  saved?: ChatDetail;
  detail?: ChatDetail;
  providerDetail?: ChatDetail;
  agentDefault?: ChatDetail;
}): ChatDetail {
  return saved ?? detail ?? providerDetail ?? agentDefault ?? 'normal';
}
