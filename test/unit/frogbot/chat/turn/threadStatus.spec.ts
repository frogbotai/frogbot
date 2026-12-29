import { describe, expect, it, vi } from 'vitest';

const { compareAndSet } = vi.hoisted(() => ({ compareAndSet: vi.fn() }));

vi.mock('../../../../../packages/frogbot/src/database/compareAndSet.js', () => ({ compareAndSet }));

import {
  threadStatus,
  topThreadStatus,
  writeThreadStatus,
} from '../../../../../packages/frogbot/src/chat/turn/threadStatus.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

function makeReq(
  chat: Record<string, unknown> | null,
  turns: Array<Record<string, unknown> | null> = [null],
) {
  let read = 0;
  const findByID = vi.fn(({ collection }: { collection: string }) =>
    Promise.resolve(
      collection === 'chats' ? chat : (turns[Math.min(read++, turns.length - 1)] ?? null),
    ),
  );

  const update = compareAndSet
    .mockReset()
    .mockImplementation(({ data }: { data: Record<string, unknown> }) => {
      if (chat) Object.assign(chat, data);

      return Promise.resolve(true);
    });

  const error = vi.fn();
  const req = {
    frogbot: {
      config: { chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' } },
      findByID,
      logger: { error },
    },
  } as unknown as FrogBotRequest;

  Object.assign(req.frogbot, { createRequest: vi.fn(() => Promise.resolve(req)) });

  return { req, findByID, update, error };
}

describe('threadStatus', () => {
  it.each([
    ['running', undefined, 'working'],
    ['running', 'failed', 'working'],
    ['awaiting', 'completed', 'blocked'],
    ['idle', 'completed', 'done'],
    ['idle', 'failed', 'failed'],
    ['idle', 'stopped', 'stopped'],
    ['idle', undefined, 'stopped'],
  ] as const)('reads a %s turn whose last turn %s as %s', (state, lastOutcome, status) => {
    expect(threadStatus({ state, lastOutcome })).toBe(status);
  });
});

describe('topThreadStatus', () => {
  it('ranks blocked over failed over working over done over stopped', () => {
    expect(topThreadStatus(['done', 'working', 'stopped'])).toBe('working');
    expect(topThreadStatus(['working', 'failed'])).toBe('failed');
    expect(topThreadStatus(['failed', 'blocked', 'working'])).toBe('blocked');
    expect(topThreadStatus(['stopped', 'done'])).toBe('done');
    expect(topThreadStatus(['stopped'])).toBe('stopped');
  });

  it('has no status for no threads', () => {
    expect(topThreadStatus([])).toBeUndefined();
  });
});

describe('writeThreadStatus', () => {
  it("saves a thread's outcome and the status that follows from it", async () => {
    const { req, update } = makeReq({ kind: 'thread', status: 'working' });

    await writeThreadStatus({ req, chatId: 4, state: 'idle', outcome: 'failed' });

    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        collection: 'chats',
        where: { id: { equals: 4 } },
        data: { lastOutcome: 'failed', status: 'failed' },
        touch: false,
      }),
    );
  });

  it('saves only the outcome of a chat that is not a thread', async () => {
    const { req, update } = makeReq({ kind: null, lastOutcome: 'failed' });

    await writeThreadStatus({ req, chatId: 4, state: 'idle', outcome: 'completed' });

    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: { lastOutcome: 'completed' } }),
    );
  });

  it('saves nothing for a person chat whose turn starts', async () => {
    const { req, update } = makeReq({ kind: null, lastOutcome: 'completed' });

    await writeThreadStatus({ req, chatId: 4, state: 'running' });

    expect(update).not.toHaveBeenCalled();
  });

  it('reads an idle thread with no new outcome from its last one', async () => {
    const { req, update } = makeReq({
      kind: 'thread',
      status: 'working',
      lastOutcome: 'completed',
    });

    await writeThreadStatus({ req, chatId: 4, state: 'idle' });

    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: { status: 'done' } }),
    );
  });

  it('writes nothing when the status and outcome already match', async () => {
    const { req, update } = makeReq({
      kind: 'thread',
      status: 'blocked',
      lastOutcome: 'completed',
    });

    await writeThreadStatus({ req, chatId: 4, state: 'awaiting' });

    expect(update).not.toHaveBeenCalled();
  });

  it('saves working when a turn was claimed after the one that ended', async () => {
    const live = new Date(Date.now() + 60_000).toISOString();
    const { req, update } = makeReq({ kind: 'thread', status: 'working' }, [
      { id: '4', state: 'running', attempt: 'next', leaseUntil: live },
    ]);

    await writeThreadStatus({ req, chatId: 4, state: 'idle', outcome: 'completed' });

    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: { lastOutcome: 'completed' } }),
    );
  });

  it('saves again when the turn changed while it saved', async () => {
    const live = new Date(Date.now() + 60_000).toISOString();
    const { req, update } = makeReq({ kind: 'thread', status: 'working' }, [
      { id: '4', state: 'idle', attempt: 'a' },
      { id: '4', state: 'running', attempt: 'b', leaseUntil: live },
      { id: '4', state: 'running', attempt: 'b', leaseUntil: live },
    ]);

    await writeThreadStatus({ req, chatId: 4, state: 'idle', outcome: 'completed' });

    expect(update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ data: { lastOutcome: 'completed', status: 'done' } }),
    );
    expect(update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ data: { status: 'working' } }),
    );
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('logs a failed write instead of throwing it', async () => {
    const { req, update, error } = makeReq({ kind: 'thread', status: 'working' });

    update.mockRejectedValue(new Error('database is down'));

    await expect(writeThreadStatus({ req, chatId: 4, state: 'awaiting' })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledOnce();
  });
});
