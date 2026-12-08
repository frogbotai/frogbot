'use client';

import { createContext, use } from 'react';

import type { ApprovalAnswer } from './adapter.js';

export type ToolActions = {
  addToolOutput: (options: { tool: string; toolCallId: string; output: unknown }) => Promise<void>;
  dismissToolCall?: (toolCallId: string) => Promise<void>;
  answerApproval?: (toolCallId: string, answer: ApprovalAnswer) => Promise<void>;
  /** The labels of the chat's modes by value, for an approval that switches mode. */
  modeLabels?: Readonly<Record<string, string>>;
  /** Deny can end the turn without a reason; otherwise a denial needs one. */
  denyWithoutReason?: boolean;
  pendingToolCallIds: ReadonlySet<string>;
  dockedToolCallIds?: ReadonlySet<string>;
  isReadonly?: boolean;
  channelLabel?: string;
  /** The person stopped the turn: calls still running show as stopped, not running. */
  aborted?: boolean;
  /** The names people see for tools, by tool slug, from the agent's manifest entry. */
  toolLabels?: Readonly<Record<string, string>>;
  /** Sends a message as the person, such as a panel's "Ask agent to fix"; unset while the agent is busy. */
  ask?: (text: string) => void;
};

export const ToolActionsContext = createContext<ToolActions | undefined>(undefined);

export function useToolActions(): ToolActions | undefined {
  return use(ToolActionsContext);
}
