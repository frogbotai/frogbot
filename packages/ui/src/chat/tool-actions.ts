'use client';

import { createContext, use } from 'react';

export type ToolActions = {
  addToolOutput: (options: { tool: string; toolCallId: string; output: unknown }) => Promise<void>;
  dismissToolCall?: (toolCallId: string) => Promise<void>;
  answerApproval?: (
    toolCallId: string,
    answer: { approved: boolean; reason?: string },
  ) => Promise<void>;
  /** Deny can end the turn without a reason; otherwise a denial needs one. */
  denyWithoutReason?: boolean;
  pendingToolCallIds: ReadonlySet<string>;
  dockedToolCallIds?: ReadonlySet<string>;
  isReadonly?: boolean;
  channelLabel?: string;
  /** The person stopped the turn: calls still running show as stopped, not running. */
  aborted?: boolean;
  /** What running calls have sent with the tool's `ctx.output`, by tool call id. */
  liveOutput?: ReadonlyMap<string, string>;
  /** The names people see for tools, by tool slug, from the agent's manifest entry. */
  toolLabels?: Readonly<Record<string, string>>;
  /** Sends a message as the person, such as a panel's "Ask agent to fix"; unset while the agent is busy. */
  ask?: (text: string) => void;
};

export const ToolActionsContext = createContext<ToolActions | undefined>(undefined);

export function useToolActions(): ToolActions | undefined {
  return use(ToolActionsContext);
}
