import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHAT_TURNS_SLUG } from '../../../../../packages/frogbot/src/chat/collections/turns.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

const { compareAndSet } = vi.hoisted(() => ({ compareAndSet: vi.fn() }));

vi.mock('../../../../../packages/frogbot/src/database/compareAndSet.js', () => ({ compareAndSet }));

const { findTurnMessage, hasPendingCalls } = vi.hoisted(() => ({
  findTurnMessage: vi.fn(),
  hasPendingCalls: vi.fn(),
}));

vi.mock('../../../../../packages/frogbot/src/chat/turn/messages.js', () => ({
  findTurnMessage,
  hasPendingCalls,
}));

const { writeThreadStatus } = vi.hoisted(() => ({ writeThreadStatus: vi.fn() }));

vi.mock('../../../../../packages/frogbot/src/chat/turn/threadStatus.js', () => ({
  writeThreadStatus,
}));

const {
  TURN_HEARTBEAT_INTERVAL,
  TURN_LEASE_DURATION,
  TURN_STOP_POLL_INTERVAL,
  claimTurn,
  closeAwaitingTurn,
  findTurnState,
  holdTurn,
  releaseTurn,
  requestStop,
  saveStartedCalls,
} = await import('../../../../../packages/frogbot/src/chat/turn/state.js');

const claim = { chatId: 7, attempt: 'attempt-1' };

function makeReq({
  turn = null,
  polled = null,
}: { turn?: Record<string, unknown> | null; polled?: Record<string, unknown> | null } = {}) {
  const detached = { frogbot: { findByID: vi.fn().mockResolvedValue(polled) } };
  const error = vi.fn();
  const findByID = vi.fn().mockResolvedValue(turn);

  const req = {
    frogbot: {
      config: {},
      createRequest: vi.fn().mockResolvedValue(detached),
      delete: vi.fn(),
      findByID,
      logger: { error },
    },
  } as unknown as FrogBotRequest;

  return { req, detached, error, findByID };
}

describe('holdTurn', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-09-24T00:00:00.000Z') });

    compareAndSet.mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renews the lease for its own attempt on a detached request every heartbeat', async () => {
    const { req, detached } = makeReq();
    const lease = holdTurn({ req, claim });

    await vi.advanceTimersByTimeAsync(TURN_HEARTBEAT_INTERVAL);

    expect(compareAndSet).toHaveBeenCalledExactlyOnceWith({
      req: detached,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [
          { id: { equals: '7' } },
          { state: { equals: 'running' } },
          { attempt: { equals: 'attempt-1' } },
        ],
      },
      data: {
        leaseUntil: new Date(Date.now() + TURN_LEASE_DURATION).toISOString(),
      },
    });
    expect(lease.signal.aborted).toBe(false);

    lease.stop();
  });

  it('aborts the turn once the lease can no longer be renewed', async () => {
    compareAndSet.mockResolvedValue(false);

    const { req } = makeReq();
    const lease = holdTurn({ req, claim });

    await vi.advanceTimersByTimeAsync(TURN_HEARTBEAT_INTERVAL);

    expect(lease.signal.aborted).toBe(true);
    expect(lease.signal.reason).toMatchObject({
      code: 'turn.in-progress',
      message: 'The turn lease was lost.',
    });

    lease.stop();
  });

  it('logs a failed renewal without aborting the turn', async () => {
    const failure = new Error('database unavailable');

    compareAndSet.mockRejectedValue(failure);

    const { req, error } = makeReq();
    const lease = holdTurn({ req, claim });

    await vi.advanceTimersByTimeAsync(TURN_HEARTBEAT_INTERVAL);

    expect(error).toHaveBeenCalledWith(
      { err: failure },
      '[frogbot] Failed to renew the chat turn lease.',
    );
    expect(lease.signal.aborted).toBe(false);

    lease.stop();
  });

  it('stops renewing once stopped', async () => {
    const { req } = makeReq();
    const lease = holdTurn({ req, claim });

    lease.stop();

    await vi.advanceTimersByTimeAsync(TURN_HEARTBEAT_INTERVAL * 3);

    expect(compareAndSet).not.toHaveBeenCalled();
  });
});

describe('findTurnState', () => {
  beforeEach(() => {
    compareAndSet.mockReset();
    findTurnMessage.mockReset();
    hasPendingCalls.mockReset();
    writeThreadStatus.mockReset();
  });

  it('reads the turn document keyed by the stringified chat id', async () => {
    const { req, findByID } = makeReq();

    await findTurnState({ req, chatId: 7 });

    expect(findByID).toHaveBeenCalledWith({
      collection: CHAT_TURNS_SLUG,
      id: '7',
      depth: 0,
      disableErrors: true,
      req,
      overrideAccess: true,
    });
  });

  it('treats a chat without a turn document as idle', async () => {
    const { req } = makeReq();

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('idle');
  });

  it('ends a running turn with an expired lease and nothing pending, then reports it failed', async () => {
    findTurnMessage.mockResolvedValue(undefined);
    compareAndSet.mockResolvedValue(true);

    const { req } = makeReq({
      turn: {
        id: '7',
        state: 'running',
        attempt: 'attempt-1',
        leaseUntil: new Date(Date.now() - 1).toISOString(),
      },
    });

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('idle');
    expect(compareAndSet).toHaveBeenCalledExactlyOnceWith({
      req,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [
          { id: { equals: '7' } },
          { state: { equals: 'running' } },
          { attempt: { equals: 'attempt-1' } },
        ],
      },
      data: { state: 'idle', attempt: expect.any(String), leaseUntil: null, stopRequestedAt: null },
    });
    expect(writeThreadStatus).toHaveBeenCalledExactlyOnceWith({
      req,
      chatId: 7,
      state: 'idle',
      outcome: 'failed',
      turnId: 'attempt-1',
    });
  });

  it('reports nothing for an expired turn whose row another server changed first', async () => {
    findTurnMessage.mockResolvedValue(undefined);
    compareAndSet.mockResolvedValue(false);

    const { req, findByID } = makeReq({
      turn: { id: '7', state: 'running', leaseUntil: new Date(Date.now() - 1).toISOString() },
    });

    findByID.mockResolvedValueOnce({
      id: '7',
      state: 'running',
      leaseUntil: new Date(Date.now() - 1).toISOString(),
    });

    findByID.mockResolvedValueOnce({ id: '7', state: 'idle' });

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('idle');
    expect(writeThreadStatus).not.toHaveBeenCalled();
  });

  it('recovers a running turn whose lease expired after its question was checkpointed', async () => {
    findTurnMessage.mockResolvedValue({ id: 'a1', parts: [] });
    hasPendingCalls.mockReturnValue(true);
    compareAndSet.mockResolvedValue(true);

    const { req } = makeReq({
      turn: {
        id: '7',
        state: 'running',
        attempt: 'crashed',
        leaseUntil: new Date(Date.now() - 1).toISOString(),
      },
    });

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('awaiting');
    expect(compareAndSet).toHaveBeenCalledExactlyOnceWith({
      req,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [
          { id: { equals: '7' } },
          { state: { equals: 'running' } },
          { attempt: { equals: 'crashed' } },
        ],
      },
      data: {
        state: 'awaiting',
        attempt: expect.any(String),
        leaseUntil: null,
        stopRequestedAt: null,
      },
    });
    expect(writeThreadStatus).toHaveBeenCalledExactlyOnceWith({
      req,
      chatId: 7,
      state: 'awaiting',
    });
  });

  it('reports a running turn while its lease is live', async () => {
    const { req } = makeReq({
      turn: { id: '7', state: 'running', leaseUntil: new Date(Date.now() + 60_000).toISOString() },
    });

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('running');
  });

  it('reports an awaiting turn while its assistant message exists', async () => {
    findTurnMessage.mockResolvedValue({ id: 'a1', parts: [] });

    const { req } = makeReq({ turn: { id: '7', state: 'awaiting', leaseUntil: null } });

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('awaiting');
    expect(compareAndSet).not.toHaveBeenCalled();
  });

  it('returns an awaiting turn to idle once its assistant message is gone', async () => {
    findTurnMessage.mockResolvedValue(undefined);
    compareAndSet.mockResolvedValue(true);

    const { req } = makeReq({
      turn: { id: '7', state: 'awaiting', attempt: 'held', leaseUntil: null },
    });

    await expect(findTurnState({ req, chatId: 7 })).resolves.toBe('idle');
    expect(compareAndSet).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          state: 'idle',
          attempt: expect.any(String),
          leaseUntil: null,
          stopRequestedAt: null,
        },
      }),
    );
  });
});

describe('stopping a turn', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-09-24T00:00:00.000Z') });

    compareAndSet.mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts once its row asks to stop its attempt, as a Stop on another instance does', async () => {
    const { req } = makeReq({
      polled: { id: '7', state: 'running', attempt: 'attempt-1', stopRequestedAt: 'now' },
    });

    const lease = holdTurn({ req, claim });

    await vi.advanceTimersByTimeAsync(TURN_STOP_POLL_INTERVAL);

    expect(lease.signal.aborted).toBe(true);
    expect(lease.stopped()).toBe(true);

    lease.stop();
  });

  it('ignores a stop requested for another attempt', async () => {
    const { req } = makeReq({
      polled: { id: '7', state: 'running', attempt: 'attempt-2', stopRequestedAt: 'now' },
    });

    const lease = holdTurn({ req, claim });

    await vi.advanceTimersByTimeAsync(TURN_STOP_POLL_INTERVAL * 3);

    expect(lease.signal.aborted).toBe(false);
    expect(lease.stopped()).toBe(false);

    lease.stop();
  });

  it('stops a turn held on this instance at once', async () => {
    const { req } = makeReq({
      turn: {
        id: '7',
        state: 'running',
        attempt: 'attempt-1',
        leaseUntil: new Date(Date.now() + 60_000).toISOString(),
      },
    });

    const lease = holdTurn({ req, claim });

    await expect(requestStop({ req, chatId: 7, turnId: 'attempt-1' })).resolves.toEqual({
      stopped: true,
    });
    expect(lease.stopped()).toBe(true);
    expect(compareAndSet).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          and: [
            { id: { equals: '7' } },
            { state: { equals: 'running' } },
            { attempt: { equals: 'attempt-1' } },
          ],
        },
        data: { stopRequestedAt: new Date().toISOString() },
      }),
    );

    lease.stop();
  });

  it('names the turn running instead of a stale one', async () => {
    compareAndSet.mockResolvedValue(false);

    const { req } = makeReq({
      turn: {
        id: '7',
        state: 'running',
        attempt: 'attempt-2',
        leaseUntil: new Date(Date.now() + 60_000).toISOString(),
      },
    });

    await expect(requestStop({ req, chatId: 7, turnId: 'attempt-1' })).resolves.toEqual({
      stopped: false,
      currentTurnId: 'attempt-2',
    });
  });
});

describe("saving a chat's status when its turn changes", () => {
  beforeEach(() => {
    compareAndSet.mockReset().mockResolvedValue(true);
    findTurnMessage.mockReset();
    writeThreadStatus.mockReset();
  });

  it('saves a claimed turn as running', async () => {
    const { req } = makeReq({ turn: { id: '7', state: 'idle' } });

    await expect(claimTurn({ req, chatId: 7, from: 'idle' })).resolves.toMatchObject({
      chatId: 7,
    });
    expect(writeThreadStatus).toHaveBeenCalledExactlyOnceWith({ req, chatId: 7, state: 'running' });
  });

  it('saves nothing when the claim is lost', async () => {
    compareAndSet.mockResolvedValue(false);

    const { req } = makeReq({ turn: { id: '7', state: 'awaiting' } });

    findTurnMessage.mockResolvedValue({ id: 'a1', parts: [] });

    await expect(claimTurn({ req, chatId: 7, from: 'awaiting' })).resolves.toBeUndefined();
    expect(writeThreadStatus).not.toHaveBeenCalled();
  });

  it('saves how a released turn ended', async () => {
    const { req } = makeReq();

    await releaseTurn({ req, claim, state: 'idle', outcome: 'stopped' });

    expect(writeThreadStatus).toHaveBeenCalledExactlyOnceWith({
      req,
      chatId: 7,
      state: 'idle',
      outcome: 'stopped',
      turnId: claim.attempt,
    });
  });

  it('saves a turn that waits on a person without an outcome', async () => {
    const { req } = makeReq();

    await releaseTurn({ req, claim, state: 'awaiting', outcome: 'completed' });

    expect(writeThreadStatus).toHaveBeenCalledExactlyOnceWith({
      req,
      chatId: 7,
      state: 'awaiting',
    });
  });

  it('saves nothing when another runner holds the turn', async () => {
    compareAndSet.mockResolvedValue(false);

    const { req } = makeReq();

    await expect(releaseTurn({ req, claim, state: 'idle', outcome: 'failed' })).resolves.toBe(
      false,
    );
    expect(writeThreadStatus).not.toHaveBeenCalled();
  });

  it('saves a turn a denied call closed as stopped', async () => {
    const { req } = makeReq({ turn: { id: '7', state: 'awaiting', attempt: 'attempt-3' } });

    await expect(closeAwaitingTurn({ req, chatId: 7 })).resolves.toBe(true);

    expect(writeThreadStatus).toHaveBeenCalledExactlyOnceWith({
      req,
      chatId: 7,
      state: 'idle',
      outcome: 'stopped',
      turnId: 'attempt-3',
    });
  });

  it('closes nothing when the turn no longer waits on a person', async () => {
    const { req } = makeReq({ turn: { id: '7', state: 'running', attempt: 'attempt-3' } });

    await expect(closeAwaitingTurn({ req, chatId: 7 })).resolves.toBe(false);

    expect(compareAndSet).not.toHaveBeenCalled();
    expect(writeThreadStatus).not.toHaveBeenCalled();
  });
});

describe('saveStartedCalls', () => {
  beforeEach(() => {
    compareAndSet.mockReset().mockResolvedValue(true);
  });

  it('saves a tool start only for a turn nobody stopped', async () => {
    const { req } = makeReq();
    const calls = [{ toolCallId: 'call-1', toolName: 'run_build' }];

    await saveStartedCalls({ req, claim, calls: calls as never });

    expect(compareAndSet).toHaveBeenCalledExactlyOnceWith({
      req,
      collection: CHAT_TURNS_SLUG,
      where: {
        and: [
          {
            and: [
              { id: { equals: '7' } },
              { state: { equals: 'running' } },
              { attempt: { equals: 'attempt-1' } },
            ],
          },
          { stopRequestedAt: { exists: false } },
        ],
      },
      data: { startedCalls: calls },
    });
  });
});
