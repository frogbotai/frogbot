'use client';

import { getToolName, isToolUIPart, type UIMessage } from 'ai';
import { createContext, use, useMemo } from 'react';

import { resolveToolRenderer, type ToolPartValue, type ToolRenderer } from './tool-registry.js';

/** The tool calls waiting for the person's answer or approval, by tool call id. */
export type WaitingDecisions = {
  /** Waiting in the thread. */
  inline: ReadonlySet<string>;
  /** Drawn in the composer's place, which the thread leaves out until answered. */
  docked: ReadonlySet<string>;
};

export const WaitingDecisionsContext = createContext<WaitingDecisions>({
  inline: new Set(),
  docked: new Set(),
});

export function useWaitingDecisions(): WaitingDecisions {
  return use(WaitingDecisionsContext);
}

export const WAITING_SELECTOR = '[data-waiting-tool-call]';

/** Whether a waiting call of `tool` shows in the composer's place, from the agent's `composerTools`. */
export function waitsInComposer(tool: string, composerTools: readonly string[] | undefined) {
  return composerTools?.includes(tool) ?? false;
}

function callIds(parts: readonly ToolPartValue[]): ReadonlySet<string> {
  return new Set(parts.map(({ toolCallId }) => toolCallId));
}

/**
 * The tool calls of the last message that wait for the person, once its turn is over. While
 * `hidden`, after a stop or an error, their cards are left out but the calls still count.
 */
export function useWaitingCalls({
  message,
  pending,
  hidden,
  toolRenderers,
  composerTools,
}: {
  message: UIMessage | undefined;
  pending: boolean;
  hidden: boolean;
  toolRenderers: readonly ToolRenderer[];
  composerTools: readonly string[] | undefined;
}) {
  const settled = pending ? undefined : message;

  return useMemo(() => {
    const parts = settled?.role === 'assistant' ? settled.parts.filter(isToolUIPart) : [];

    const running = parts.filter(({ state }) => state === 'input-available');
    const approvals = parts.filter(
      (part) => part.state === 'approval-requested' && part.approval.isAutomatic !== true,
    );

    const shown = parts.filter(
      (part) =>
        approvals.includes(part) ||
        (running.includes(part) && resolveToolRenderer(toolRenderers, getToolName(part))),
    );

    const waiting = hidden ? [] : shown;
    const isDocked = (part: ToolPartValue) => waitsInComposer(getToolName(part), composerTools);
    const dockedParts = waiting.filter(isDocked);
    const decisions: WaitingDecisions = {
      inline: callIds(waiting.filter((part) => !isDocked(part))),
      docked: callIds(dockedParts),
    };

    return {
      pendingToolCallIds: callIds(running),
      approvalToolCallIds: callIds(approvals),
      dockedParts,
      decisions,
      count: running.length + approvals.length,
    };
  }, [composerTools, hidden, settled, toolRenderers]);
}
