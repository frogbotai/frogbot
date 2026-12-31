import { randomUUID } from 'node:crypto';

import type { StartedCall } from '../../agents/tools.js';
import type { DocID } from '../../collections/config/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import { frogbotError } from '../../errors/catalog.js';
import type { Where } from '../../types/payload.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
import { isDraining } from './drain.js';
import { deleteTurnEvents, expireTurnEvents } from './events.js';
import { findTurnMessage, hasPendingCalls } from './messages.js';
import { endStoppedTurn, resumeTurn } from './resume.js';
import { endTurnRow } from './threadEnds.js';
import { takeBackNotices } from './threadRecovery.js';
import type { TurnOutcome } from './threadStatus.js';
import { writeThreadStatus } from './threadStatus.js';
import { stopHoldColumns, usesThreads } from './threadWakes.js';
import type { TurnClaim, TurnState } from './types.js';
import { usesJobTurns } from './usesJobTurns.js';

export const TURN_LEASE_DURATION = 60_000;
export const TURN_HEARTBEAT_INTERVAL = 20_000;
/** How often the instance running a turn checks its row for a Stop sent to another instance. */
export const TURN_STOP_POLL_INTERVAL = 500;

const localTurns = new Map<string, () => void>();

export type TurnDocument = {
  id: string;
  state: TurnState;
  attempt?: string | null;
  leaseUntil?: string | null;
  stopRequestedAt?: string | null;
  /** The job running the turn, when it runs as one. */
  job?: string | null;
  /** How many times the turn resumed after its server went away. */
  resumes?: number | null;
  /** The tool calls a job turn started since it last saved a step. */
  startedCalls?: StartedCall[] | null;
  /** The turn ids it resumed from, oldest first, so a Stop that names one still stops it. */
  resumedFrom?: string[] | null;
  /** Turns the chat ran on its own for thread results since a person last wrote, when an agent has `coordinator`. */
  threadWakes?: number | null;
  /** Set by a Stop: the chat's thread results wait for a person. */
  threadsHeld?: boolean | null;
  /** The turn last counted in `threadWakes`. */
  wakeTurn?: string | null;
  /** The chat is held only to compact it, so no turn runs. */
  compacting?: boolean | null;
};

export async function findTurnState({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<TurnState> {
  const turn = await findTurn({ req, chatId });

  if (!turn || turn.state === 'idle') return 'idle';

  if (turn.state === 'running' && !isExpired(turn.leaseUntil)) return 'running';

  if (turn.state === 'running' && turn.job) {
    if (isDraining()) return 'running';

    const resumed = await resumeTurn({ req, turn });

    if (resumed === 'claimed' || resumed === 'postponed') return 'running';
    if (resumed === 'lost' || resumed === 'ended') return findTurnState({ req, chatId });
  }

  const message = await findTurnMessage({ req, chatId });

  if (turn.state === 'awaiting' && message) return 'awaiting';

  if (turn.state === 'running' && !(message && hasPendingCalls(message))) {
    const taken = await takeBackNotices({ req, turn });

    if (!taken) return findTurnState({ req, chatId });

    const outcome = turn.compacting || taken.unstarted ? undefined : 'failed';

    const ended = await endTurnRow({
      req,
      chatId,
      where: rowWhere(taken.turn),
      data: {
        state: 'idle',
        attempt: randomUUID(),
        leaseUntil: null,
        stopRequestedAt: null,
        ...taken.data,
      },
      ...(outcome && turn.attempt ? { end: { turnId: turn.attempt, outcome } } : {}),
    });

    if (!ended) return findTurnState({ req, chatId });

    await deleteTurnEvents({ req, chatId });
    await writeThreadStatus({ req, chatId, state: 'idle', outcome: 'failed' });

    await writeThreadStatus({ req, chatId, state: 'idle', ...(outcome ? { outcome } : {}) });

    return 'idle';
  }

  const state = turn.state === 'running' ? 'awaiting' : 'idle';

  const recovered = await compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: rowWhere(turn),
    data: { state, attempt: randomUUID(), leaseUntil: null, stopRequestedAt: null },
  });

  if (!recovered) return findTurnState({ req, chatId });

  await deleteTurnEvents({ req, chatId });
  await writeThreadStatus({ req, chatId, state });

  return state;
}

export async function claimTurn({
  req,
  chatId,
  from,
  compacting = false,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  from: 'idle' | 'awaiting';
  /** The claim only compacts the chat, so one whose server goes away leaves no failed turn. */
  compacting?: boolean;
}): Promise<TurnClaim | undefined> {
  if ((await findTurnState({ req, chatId })) !== from) return undefined;

  const attempt = randomUUID();
  const data = {
    state: 'running',
    attempt,
    leaseUntil: leaseUntil(),
    stopRequestedAt: null,
    ...newTurnColumns(req),
    ...(usesThreads(req.frogbot.config) ? { compacting } : {}),
  };

  const where: Where =
    from === 'awaiting'
      ? { and: [{ id: { equals: String(chatId) } }, { state: { equals: 'awaiting' } }] }
      : {
          and: [
            { id: { equals: String(chatId) } },
            {
              or: [
                { state: { equals: 'idle' } },
                {
                  and: [
                    { state: { equals: 'running' } },
                    { leaseUntil: { less_than: new Date().toISOString() } },
                  ],
                },
              ],
            },
          ],
        };

  if (await compareAndSet({ req, collection: CHAT_TURNS_SLUG, where, data })) {
    await writeThreadStatus({ req, chatId, state: 'running' });

    return { chatId, attempt };
  }

  if (from === 'awaiting') return undefined;

  try {
    await req.frogbot.create({
      collection: CHAT_TURNS_SLUG,
      data: { id: String(chatId), ...data },
      req,
      overrideAccess: true,
    });
  } catch (error) {
    if (await findTurn({ req, chatId })) return undefined;

    throw error;
  }

  await writeThreadStatus({ req, chatId, state: 'running' });

  return { chatId, attempt };
}

export async function renewTurn({
  req,
  claim,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
}): Promise<boolean> {
  return compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: runningWhere(claim),
    data: { leaseUntil: leaseUntil() },
  });
}

export type TurnHold = {
  signal: AbortSignal;
  stop: () => void;
  /** Whether someone stopped the turn with `requestStop`, on this instance or another. */
  stopped: () => boolean;
};

export function holdTurn({ req, claim }: { req: FrogBotRequest; claim: TurnClaim }): TurnHold {
  const controller = new AbortController();
  const heartbeatReq = req.frogbot.createRequest({});
  let stopped = false;

  const stopTurn = () => {
    stopped = true;
    controller.abort(new DOMException('The turn was stopped.', 'AbortError'));
  };

  const timer = setInterval(() => {
    void heartbeatReq
      .then((detached) => renewTurn({ req: detached, claim }))
      .then(
        (renewed) => {
          if (!renewed && !controller.signal.aborted) {
            controller.abort(frogbotError('turn.in-progress', 'The turn lease was lost.'));
          }
        },
        (error: unknown) => {
          req.frogbot.logger.error(
            { err: error },
            '[frogbot] Failed to renew the chat turn lease.',
          );
        },
      );
  }, TURN_HEARTBEAT_INTERVAL);

  let polling = false;

  const poll = setInterval(() => {
    if (polling || controller.signal.aborted) return;

    polling = true;

    void heartbeatReq
      .then((detached) => findTurn({ req: detached, chatId: claim.chatId }))
      .then(
        (turn) => {
          if (turn?.attempt === claim.attempt && turn.stopRequestedAt) stopTurn();
        },
        (error: unknown) => {
          req.frogbot.logger.error({ err: error }, '[frogbot] Failed to check for a turn stop.');
        },
      )
      .finally(() => {
        polling = false;
      });
  }, TURN_STOP_POLL_INTERVAL);

  timer.unref?.();
  poll.unref?.();
  localTurns.set(claim.attempt, stopTurn);

  return {
    signal: controller.signal,
    stop: () => {
      clearInterval(timer);
      clearInterval(poll);
      localTurns.delete(claim.attempt);
    },
    stopped: () => stopped,
  };
}

/**
 * Stops the running turn `turnId` (its claim's `attempt`, or that of a turn it resumed from)
 * wherever it runs. The instance running it stops at once when that is this one, and within
 * `TURN_STOP_POLL_INTERVAL` otherwise. A job turn nobody runs, such as one a stopping server handed
 * over, ends here. Returns the turn running instead, or `null`, when `turnId` is no longer running.
 */
export async function requestStop({
  req,
  chatId,
  turnId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  turnId: string;
}): Promise<{ stopped: true } | { stopped: false; currentTurnId: string | null }> {
  for (;;) {
    const turn = await findTurn({ req, chatId });
    const attempt = turn?.attempt;
    const unheld = isExpired(turn?.leaseUntil);

    if (turn?.state !== 'running' || !attempt || (unheld && !turn.job)) {
      return { stopped: false, currentTurnId: null };
    }

    if (attempt !== turnId && !turn.resumedFrom?.includes(turnId)) {
      return { stopped: false, currentTurnId: attempt };
    }

    const stopRequestedAt = turn.stopRequestedAt ?? new Date().toISOString();

    const requested = await compareAndSet({
      req,
      collection: CHAT_TURNS_SLUG,
      where: runningWhere({ chatId, attempt }),
      data: { stopRequestedAt, ...stopHoldColumns(req) },
    });

    if (!requested) continue;

    const stopLocal = localTurns.get(attempt);

    if (stopLocal) stopLocal();
    else if (unheld) {
      await endStoppedTurn({ req, turn: { ...turn, stopRequestedAt } }).catch((error: unknown) => {
        req.frogbot.logger.error(
          { err: error, chatId },
          '[frogbot] Failed to end a stopped turn. It is tried again within a minute.',
        );
      });
    }

    return { stopped: true };
  }
}

/**
 * Whether `claim` still holds the chat's turn, even past its lease, because nobody else has
 * claimed it: a runner that no longer holds it, such as one another server resumed, writes nothing.
 */
export async function holdsClaim({
  req,
  claim,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
}): Promise<boolean> {
  const turn = await findTurn({ req, chatId: claim.chatId });

  return turn?.state === 'running' && turn.attempt === claim.attempt;
}

/**
 * Records the job running `claim`'s turn, so another server can resume it if this one goes away.
 * It fails when `claim` no longer holds the chat, or when this job already runs the turn, so a
 * second claim of the same job never runs the turn again.
 */
export async function markTurnJob({
  req,
  claim,
  job,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job: DocID;
}): Promise<boolean> {
  return compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: {
      and: [
        runningWhere(claim),
        { leaseUntil: { greater_than: new Date().toISOString() } },
        { or: [{ job: { exists: false } }, { job: { not_equals: String(job) } }] },
      ],
    },
    data: { job: String(job) },
  });
}

/**
 * Gives `claim`'s turn up for another server to resume: its lease ends now, and `job`, when given,
 * records the job that holds its input. A stopping server hands its job turns over this way.
 */
export async function handOverTurn({
  req,
  claim,
  job,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job?: DocID;
}): Promise<boolean> {
  return compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: runningWhere(claim),
    data: {
      leaseUntil: new Date(Date.now() - 1).toISOString(),
      ...(job === undefined ? {} : { job: String(job) }),
    },
  });
}

/**
 * Takes `claim`'s turn back for `job`, the job that holds its input, once its lease ran out, as a
 * draining server leaves a turn it queued and never started. Renews the lease unless someone else
 * resumed the turn first or stopped it.
 */
export async function takeOverTurn({
  req,
  claim,
  job,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job: DocID;
}): Promise<boolean> {
  return compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: {
      and: [
        runningWhere(claim),
        { job: { equals: String(job) } },
        { leaseUntil: { less_than: new Date().toISOString() } },
        { stopRequestedAt: { exists: false } },
      ],
    },
    data: { leaseUntil: leaseUntil() },
  });
}

/**
 * Saves the calls `claim`'s turn started. `false` when `claim` no longer holds the chat or someone
 * stopped it, so a stopped turn starts no other tool, even before its runner sees the Stop.
 */
export async function saveStartedCalls({
  req,
  claim,
  calls,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  calls: StartedCall[];
}): Promise<boolean> {
  return compareAndSet({
    req,
    collection: CHAT_TURNS_SLUG,
    where: { and: [runningWhere(claim), { stopRequestedAt: { exists: false } }] },
    data: { startedCalls: calls },
  });
}

/**
 * Whether `job` still holds the input of a turn that has to resume: its lease ran out, or a
 * resume claimed it and hasn't started.
 */
export async function isJobNeeded({
  req,
  claim,
  job,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  job: DocID;
}): Promise<boolean> {
  const turn = await findTurn({ req, chatId: claim.chatId });

  if (turn?.state !== 'running' || turn.job !== String(job)) return false;

  return turn.attempt !== claim.attempt || isExpired(turn.leaseUntil);
}

/** Whether `claim` is still the chat's running turn, so its runner may write. */
export async function isCurrentClaim({
  req,
  claim,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
}): Promise<boolean> {
  const turn = await findTurn({ req, chatId: claim.chatId });

  return turn?.state === 'running' && turn.attempt === claim.attempt && !isExpired(turn.leaseUntil);
}

/** When someone stopped `claim`'s turn with `requestStop`, or `undefined` if nobody did. */
export async function findStopRequestedAt({
  req,
  claim,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
}): Promise<string | undefined> {
  const turn = await findTurn({ req, chatId: claim.chatId });

  return (turn?.attempt === claim.attempt && turn.stopRequestedAt) || undefined;
}

/**
 * Ends `claim`'s hold on its chat, leaving the turn `idle` or `awaiting` a person. `outcome` says
 * how a turn that ran ended; leave it out when nothing ran, so the chat keeps its last outcome.
 */
export async function releaseTurn({
  req,
  claim,
  state,
  outcome,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  state: 'idle' | 'awaiting';
  outcome?: TurnOutcome;
}): Promise<boolean> {
  const released = await endTurnRow({
    req,
    chatId: claim.chatId,
    where: runningWhere(claim),
    data: { state, attempt: randomUUID(), leaseUntil: null, stopRequestedAt: null },
    ...(state === 'idle' && outcome ? { end: { turnId: claim.attempt, outcome } } : {}),
  });

  if (!released) return false;

  if (state === 'idle') expireTurnEvents({ req, chatId: claim.chatId });

  await writeThreadStatus({
    req,
    chatId: claim.chatId,
    state,
    ...(state === 'idle' && outcome ? { outcome } : {}),
  });

  return true;
}

export async function closeAwaitingTurn({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<boolean> {
  const turn = await findTurn({ req, chatId });

  if (turn?.state !== 'awaiting') return false;

  const closed = await endTurnRow({
    req,
    chatId,
    where: rowWhere(turn),
    data: { state: 'idle', attempt: randomUUID(), leaseUntil: null, stopRequestedAt: null },
    ...(turn.attempt ? { end: { turnId: turn.attempt, outcome: 'stopped' } } : {}),
  });

  if (!closed) return false;

  expireTurnEvents({ req, chatId });

  await writeThreadStatus({ req, chatId, state: 'idle', outcome: 'stopped' });

  return true;
}

export async function findTurn({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<TurnDocument | null> {
  return (await req.frogbot.findByID({
    collection: CHAT_TURNS_SLUG,
    id: String(chatId),
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as TurnDocument | null;
}

function rowWhere({ id, state, attempt }: TurnDocument): Where {
  return {
    and: [
      { id: { equals: id } },
      { state: { equals: state } },
      ...(attempt ? [{ attempt: { equals: attempt } }] : []),
    ],
  };
}

function runningWhere({ chatId, attempt }: TurnClaim): Where {
  return {
    and: [
      { id: { equals: String(chatId) } },
      { state: { equals: 'running' } },
      { attempt: { equals: attempt } },
    ],
  };
}

function newTurnColumns(req: FrogBotRequest): {
  job?: null;
  resumes?: 0;
  startedCalls?: null;
  resumedFrom?: null;
} {
  return usesJobTurns(req.frogbot.config)
    ? { job: null, resumes: 0, startedCalls: null, resumedFrom: null }
    : {};
}

export function leaseUntil(): string {
  return new Date(Date.now() + TURN_LEASE_DURATION).toISOString();
}

export function isExpired(value: string | null | undefined): boolean {
  return !value || new Date(value).getTime() <= Date.now();
}
