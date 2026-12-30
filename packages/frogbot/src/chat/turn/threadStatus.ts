import type { DocID } from '../../collections/config/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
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

type StatusTurn = {
  id: string;
  state: TurnState;
  attempt?: string | null;
  leaseUntil?: string | null;
};

const STATUS_WRITE_ATTEMPTS = 3;

/**
 * Saves on the chat how its turn now stands: `outcome`, when a turn just ended, as `lastOutcome`,
 * and, for a thread, the `status` that follows. A thread's status follows its turn row as it
 * stands, so a turn claimed while an earlier one saves its end still reads `working`; `state`
 * counts only while the row agrees or is a lease that ran out. It reads both again after each
 * write and saves again when either moved. A failed write is logged, never thrown, so the turn's
 * own state change always stands. It writes only these two columns, so it never saves an old copy
 * of the chat's other fields, such as `deletedAt`. A turn run inside its caller's transaction
 * writes them in that transaction, which already holds the chat's row, so they commit or roll
 * back with the turn's own rows; any other turn writes them on a request of its own.
 */
export async function writeThreadStatus({
  req: turnReq,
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
    const req =
      (await turnReq.transactionID) == null ? await turnReq.frogbot.createRequest({}) : turnReq;

    const collection = messagesConfig(req).chatsSlug;

    for (let attempt = 0; attempt < STATUS_WRITE_ATTEMPTS; attempt += 1) {
      const chat = await findStatusChat({ req, collection, chatId });

      if (!chat) return;

      const isThread = chat.kind === 'thread';
      const turn = isThread ? await findStatusTurn({ req, chatId }) : null;
      const status = isThread
        ? threadStatus({
            state: currentState({ turn, state }),
            lastOutcome: outcome ?? chat.lastOutcome,
          })
        : undefined;

      const data = {
        ...(outcome && outcome !== chat.lastOutcome ? { lastOutcome: outcome } : {}),
        ...(status && status !== chat.status ? { status } : {}),
      };

      if (Object.keys(data).length === 0) return;

      await compareAndSet({
        req,
        collection,
        where: { id: { equals: chatId } },
        data,
        touch: false,
      });
    }
  } catch (error) {
    turnReq.frogbot.logger.error(
      { err: error, chatId },
      "[frogbot] Failed to save a chat's status.",
    );
  }
}

async function findStatusChat({
  req,
  collection,
  chatId,
}: {
  req: FrogBotRequest;
  collection: string;
  chatId: DocID;
}): Promise<StatusChat | null> {
  return (await req.frogbot.findByID({
    collection,
    id: chatId,
    depth: 0,
    disableErrors: true,
    select: { kind: true, status: true, lastOutcome: true },
    trash: true,
    req,
    overrideAccess: true,
  })) as StatusChat | null;
}

async function findStatusTurn({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<StatusTurn | null> {
  return (await req.frogbot.findByID({
    collection: CHAT_TURNS_SLUG,
    id: String(chatId),
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as StatusTurn | null;
}

function currentState({ turn, state }: { turn: StatusTurn | null; state: TurnState }): TurnState {
  if (!turn) return state;
  if (turn.state !== 'running') return turn.state;

  return turn.leaseUntil && new Date(turn.leaseUntil).getTime() > Date.now() ? 'running' : state;
}
