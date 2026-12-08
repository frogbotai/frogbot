import type { TurnState } from '@frogbotai/protocol';

import type { DocID } from '../../collections/config/types.js';
import type { ToolGrant } from '../../tools/approval.js';

export type { TurnState };

export type TurnClaim = {
  chatId: DocID;
  attempt: string;
};

export type TurnActor = {
  user: { collection: string; id: DocID } | null;
  /** Set when server code, such as another agent, sent the message rather than a person. */
  via?: 'code';
  channel?: {
    piece: string;
    account?: string;
    id: string;
    username?: string;
    name?: string;
  };
};

export type ClientToolSettlement = {
  outcome: 'answered' | 'dismissed' | 'cancelled' | 'approved' | 'denied';
  /** `chat` when the person allowed the call for the whole chat. */
  scope?: 'chat';
  actor: TurnActor;
  at: string;
};

export type PendingCall = {
  toolCallId: string;
  toolName: string;
  input: unknown;
  /**
   * Set when the call waits for a person to approve it, with the reason shown to them. `grant` is
   * set when they may allow it for the whole chat (`scope: 'chat'`), not only once. `switchMode`
   * is the mode a hook offers to switch to when they approve, sent back as the answer's `mode`.
   */
  approval?: { reason?: string; grant?: ToolGrant; switchMode?: string };
  messageId: string;
  chatId: DocID;
  agentSlug: string;
  createdAt: string;
};

export type ClientToolsOption = {
  kinds: readonly string[];
  /** Someone in this run can answer a tool's approval request. */
  approval?: boolean;
};

export type MessageDelivery = 'queue' | 'steer';
