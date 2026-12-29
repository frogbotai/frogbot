import type { DocID } from '../../collections/config/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { messagesConfig } from './messages.js';
import type { TurnState } from './types.js';

/**
 * Where a thread stands, strongest first: when one status stands for several threads, the first
 * one any of them has wins.
 */
export const THREAD_STATUSES = ['blocked', 'failed', 'working', 'done', 'stopped'] as const;

export type ThreadStatus = (typeof THREAD_STATUSES)[number];

/** How a chat's last turn ended. */
export const TURN_OUTCOMES = ['completed', 'failed', 'stopped'] as const;

export type TurnOutcome = (typeof TURN_OUTCOMES)[number];

const IDLE_STATUS: Record<TurnOutcome, ThreadStatus> = {
  completed: 'done',
  failed: 'failed',
  stopped: 'stopped',
};

/** A thread's status from its turn state and how its last turn ended. An idle thread that never finished a turn reads `stopped`. */
export function threadStatus({
  state,
  lastOutcome,
}: {
  state: TurnState;
  lastOutcome?: TurnOutcome | null;
}): ThreadStatus {
  if (state === 'running') return 'working';
  if (state === 'awaiting') return 'blocked';

  return IDLE_STATUS[lastOutcome ?? 'stopped'];
}

/** The one status that stands for all of `statuses`, as a parent's summary shows it. */
export function topThreadStatus(statuses: Iterable<ThreadStatus>): ThreadStatus | undefined {
  let top: number | undefined;

  for (const status of statuses) {
    const rank = THREAD_STATUSES.indexOf(status);

    if (top === undefined || rank < top) top = rank;
  }

  return top === undefined ? undefined : THREAD_STATUSES[top];
}

type StatusChat = {
  kind?: string | null;
  status?: ThreadStatus | null;
  lastOutcome?: TurnOutcome | null;
};

/**
 * Saves on the chat how its turn now stands: `outcome`, when a turn just ended, as `lastOutcome`,
 * and, for a thread, the `status` that follows from `state`. A failed write is logged, never
 * thrown, so the turn's own state change always stands.
 */
export async function writeThreadStatus({
  req,
  chatId,
  state,
  outcome,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  state: TurnState;
  outcome?: TurnOutcome;
}): Promise<void> {
  try {
    const collection = messagesConfig(req).chatsSlug;
    const chat = (await req.frogbot.findByID({
      collection,
      id: chatId,
      depth: 0,
      disableErrors: true,
      select: { kind: true, status: true, lastOutcome: true },
      trash: true,
      req,
      overrideAccess: true,
    })) as StatusChat | null;

    if (!chat) return;

    const status =
      chat.kind === 'thread'
        ? threadStatus({ state, lastOutcome: outcome ?? chat.lastOutcome })
        : undefined;

    const data = {
      ...(outcome && outcome !== chat.lastOutcome ? { lastOutcome: outcome } : {}),
      ...(status && status !== chat.status ? { status } : {}),
    };

    if (Object.keys(data).length === 0) return;

    await req.frogbot.update({
      collection,
      id: chatId,
      data,
      depth: 0,
      trash: true,
      req,
      overrideAccess: true,
    });
  } catch (error) {
    req.frogbot.logger.error({ err: error, chatId }, "[frogbot] Failed to save a chat's status.");
  }
}
