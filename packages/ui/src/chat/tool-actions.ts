'use client';

import { createContext, use } from 'react';

import type { UndoChangeOutcome } from './adapter.js';
import type { ComposerAttachInput } from './composer/composer.js';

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
  isReadonly?: boolean;
  channelLabel?: string;
  /** The person stopped the turn: calls still running show as stopped, not running. */
  aborted?: boolean;
  /** The agent's turn is running, so a saved call can't be rewritten yet: Undo waits for it. */
  running?: boolean;
  /**
   * Sets back one field an `update_records` call changed, and marks its row Undone once the server
   * confirms. Unset when the adapter can't, or the chat is read-only.
   */
  undoChange?: (toolCallId: string, changeId: string) => Promise<UndoChangeOutcome>;
  /** The names people see for tools, by tool slug, from the agent's manifest entry. */
  toolLabels?: Readonly<Record<string, string>>;
  /** The icons of piece tools, by tool slug, from the agent's manifest entry. Cards draw them for the tool's own icon. */
  toolIcons?: Readonly<Record<string, string>>;
  /** Sends a message as the person, such as a panel's "Ask agent to fix"; unset while the agent is busy. */
  ask?: (text: string) => void;
  /** Moves focus to the chat's message box, such as a panel's "Ask" on a selection. */
  focusComposer?: () => void;
  /** Attaches files to the next message and focuses the message box; `false` when the chat can't take files. */
  attachFiles?: (items: readonly ComposerAttachInput[]) => boolean;
};

export const ToolActionsContext = createContext<ToolActions | undefined>(undefined);

export function useToolActions(): ToolActions | undefined {
  return use(ToolActionsContext);
}
