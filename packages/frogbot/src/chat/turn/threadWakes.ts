import type { AgentConfig } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
import type { TurnClaim } from './types.js';

/** How many turns a chat runs on its own for thread results when `coordinator.maxWakes` is unset. */
export const DEFAULT_MAX_WAKES = 3;

/** Starts the `clientNonce` of a parent's message that reports a thread's result. */
export const THREAD_NOTICE_NONCE = 'thread-notice:';

const CHARGE_ATTEMPTS = 3;

type WakeRow = {
  threadWakes?: number | null;
  threadsHeld?: boolean | null;
  attempt?: string | null;
  wakeTurn?: string | null;
};

/** Whether some agent has `coordinator`, so the turn rows keep the wake count and the hold. */
export function usesThreads({
  agents,
}: {
  agents?: readonly Pick<AgentConfig, 'coordinator'>[];
}): boolean {
  return (agents ?? []).some((agent) => agent.coordinator !== undefined);
}

/** A message the turn engine sent a parent for a thread's result: sent as code, with the notice nonce. */
export function isThreadNotice(message: {
  clientNonce?: string | null;
  author?: { via?: 'code' } | null;
}): boolean {
  return (
    message.author?.via === 'code' && message.clientNonce?.startsWith(THREAD_NOTICE_NONCE) === true
  );
}

/** Whether the chat waits for a person before it reads more thread results: a Stop, or `maxWakes` turns. */
export function holdsThreadResults({
  turn,
  maxWakes,
}: {
  turn: WakeRow | null;
  maxWakes: number;
}): boolean {
  return turn?.threadsHeld === true || (turn?.threadWakes ?? 0) >= maxWakes;
}

/**
 * Counts one turn `claim` runs on its own for thread results. `false`, and nothing counted, when
 * the chat already holds its results, so the caller runs nothing.
 */
export async function chargeThreadWake({
  req,
  claim,
  maxWakes,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  maxWakes: number;
}): Promise<boolean> {
  for (let attempt = 0; attempt < CHARGE_ATTEMPTS; attempt += 1) {
    const turn = await findWakeRow({ req, claim });

    if (!turn || holdsThreadResults({ turn, maxWakes })) return false;

    const wakes = turn.threadWakes ?? 0;

    const charged = await compareAndSet({
      req,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [
          { id: { equals: String(claim.chatId) } },
          { attempt: { equals: claim.attempt } },
          wakes === 0
            ? { or: [{ threadWakes: { equals: 0 } }, { threadWakes: { exists: false } }] }
            : { threadWakes: { equals: wakes } },
          { or: [{ threadsHeld: { equals: false } }, { threadsHeld: { exists: false } }] },
        ],
      },
      data: { threadWakes: wakes + 1, wakeTurn: claim.attempt },
    });

    if (charged) return true;
  }

  return false;
}

/** Gives back the wake-up counted for `claim`, whose turn read no result, while it still holds the chat. */
export async function refundThreadWake({
  req,
  claim,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
}): Promise<void> {
  for (let attempt = 0; attempt < CHARGE_ATTEMPTS; attempt += 1) {
    const turn = await findWakeRow({ req, claim });
    const wakes = turn?.threadWakes ?? 0;

    if (turn?.wakeTurn !== claim.attempt || wakes === 0) return;

    const refunded = await compareAndSet({
      req,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [
          { id: { equals: String(claim.chatId) } },
          { attempt: { equals: claim.attempt } },
          { wakeTurn: { equals: claim.attempt } },
          { threadWakes: { equals: wakes } },
        ],
      },
      data: { threadWakes: wakes - 1, wakeTurn: null },
    });

    if (refunded) return;
  }
}

async function findWakeRow({
  req,
  claim,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
}): Promise<WakeRow | undefined> {
  const turn = (await req.frogbot.findByID({
    collection: CHAT_TURNS_SLUG,
    id: String(claim.chatId),
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as WakeRow | null;

  return turn?.attempt === claim.attempt ? turn : undefined;
}

/**
 * Clears the wake count and the hold, as a person writing in the chat or resuming it does. Writes
 * nothing when no agent has `coordinator`, or when the chat has nothing to clear.
 */
export async function resetThreadWakes({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<void> {
  if (!usesThreads(req.frogbot.config)) return;

  await compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: {
      and: [
        { id: { equals: String(chatId) } },
        { or: [{ threadWakes: { greater_than: 0 } }, { threadsHeld: { equals: true } }] },
      ],
    },
    data: { threadWakes: 0, threadsHeld: false },
  });
}

/** The columns a Stop writes, so the chat holds its thread results until a person writes or resumes it. */
export function stopHoldColumns(req: FrogBotRequest): { threadsHeld?: true } {
  return usesThreads(req.frogbot.config) ? { threadsHeld: true } : {};
}
