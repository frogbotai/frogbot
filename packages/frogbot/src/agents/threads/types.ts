import type { ThreadStatus } from '../../chat/turn/threadStatus.js';
import type { DocID } from '../../collections/config/types.js';

/** Why a thread tool refused: too many threads at once, no such thread of this chat, or a turn that moved on. */
export type ThreadErrorCode = 'thread.limit' | 'thread.not-found' | 'thread.turn-changed';

/** A refusal the model reads in place of a result. Nothing was started or sent. */
export type ThreadError = { error: string; code?: ThreadErrorCode };

export type StartThreadInput = {
  agent: string;
  title: string;
  prompt: string;
  context?: string;
};

export type StartThreadResult = { threadId: DocID; status: ThreadStatus } | ThreadError;

/** One thread of the calling chat, as `list_threads` shows it. */
export type ThreadSummary = { threadId: DocID; title: string; agent: string; status: ThreadStatus };

export type ListThreadsResult = { threads: ThreadSummary[] } | ThreadError;

/** A call in a blocked thread that waits on a person. */
export type ThreadPendingCall = {
  toolCallId: string;
  toolName: string;
  input: unknown;
  /** Set when the call waits for approval, with the tool's reason. */
  approval?: { reason?: string };
};

export type ReadThreadResult =
  | {
      threadId: DocID;
      status: ThreadStatus;
      /** The thread's current or last turn, for `message_thread`'s `expectedTurnId`. */
      turnId: string | null;
      /** The final text of the thread's last reply, once it isn't working. */
      answer?: string;
      /** What the thread waits on, while it is blocked. */
      pending?: ThreadPendingCall[];
    }
  | ThreadError;

export type MessageThreadInput = {
  threadId: DocID;
  message: string;
  delivery?: 'queue' | 'steer';
  expectedTurnId?: string;
};

/** `started`: the thread was idle, so the message began a turn. `queued`: it waits for the turn in progress. */
export type MessageThreadResult =
  | { threadId: DocID; sent: 'started' | 'queued' }
  | (ThreadError & { currentTurnId?: string | null });
