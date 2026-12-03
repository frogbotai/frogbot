import type { ChatDetail } from '@frogbotai/protocol';
import { getToolName, isToolUIPart, type UIMessage } from 'ai';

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

const SKIPPED = new Set(['step-start', 'source-url', 'source-document', 'data-mention']);

const OWN_ROW_STATES = new Set(['output-error', 'output-denied']);

/** Whether a tool call renders as its own row whatever the tool: failed, denied or awaiting approval. */
export function hasOwnRow(part: ToolPartValue): boolean {
  return (
    OWN_ROW_STATES.has(part.state) ||
    (part.state === 'approval-requested' && part.approval.isAutomatic !== true)
  );
}

/** Whether a part renders nothing of its own and neither starts nor ends a run. */
export function isSkippedPart(part: Part): boolean {
  return SKIPPED.has(part.type);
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

/** A run's line when the server sent no summary: each tool's label and a count, in order. */
export function fallbackSummary({
  calls,
  toolLabels,
}: {
  calls: readonly ToolPartValue[];
  toolLabels?: Readonly<Record<string, string>>;
}): string {
  const counts = new Map<string, number>();

  for (const call of calls) {
    const name = getToolName(call);

    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  const text = [...counts]
    .map(([name, count]) => {
      const label = toolLabels?.[name] ?? name;

      return count > 1 ? `${label} ×${count}` : label;
    })
    .join(', ');

  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The level a chat shows: the person's pick, else the agent's default, else `normal`. */
export function resolveChatDetail({
  picked,
  agentDefault,
}: {
  picked?: ChatDetail;
  agentDefault?: ChatDetail;
}): ChatDetail {
  return picked ?? agentDefault ?? 'normal';
}
