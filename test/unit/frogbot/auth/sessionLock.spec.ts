import type { PayloadRequest } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { withSessionOperation } from '../../../../packages/frogbot/src/auth/operation.js';
import {
  collectionLockKey,
  userLockKey,
} from '../../../../packages/frogbot/src/auth/sessionLock.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import { memoryKV } from '../connections/oauth/fixtures.js';

const lockKey = (user: { userId: string | number } | { loginName: string }, name = 'postgres') =>
  userLockKey({ req: { payload: { db: { name } } }, collectionSlug: 'users', ...user });

const user = (userId: string | number) => lockKey({ userId });

function setup(db: object = { name: 'mongoose' }) {
  const memory = memoryKV();
  const request = () =>
    ({
      context: {},
      frogbot: { kv: memory.kv },
      payload: { db, collections: {} },
    }) as unknown as FrogBotRequest;

  const run = (keys: string[], fn: () => Promise<unknown>, req = request()) =>
    withSessionOperation({ req, collectionSlug: 'users', keys, fn });

  const hold = async (keys: string[]) => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const entered = vi.fn(() => released);
    const pending = run(keys, entered);
    await vi.waitFor(() => expect(entered).toHaveBeenCalled());

    return { pending, release };
  };

  const locked = () => [...memory.values.keys()];

  return { ...memory, hold, locked, request, run };
}

describe('session locks', () => {
  it('runs other people at once and the same person one at a time', async () => {
    const { hold, run } = setup();
    const held = await hold([user(1)]);
    const same = vi.fn(() => Promise.resolve());
    const waiting = run([user('1')], same);

    await run([user(2)], () => Promise.resolve());
    await run([collectionLockKey('users')], () => Promise.resolve());

    expect(same).not.toHaveBeenCalled();

    held.release();
    await Promise.all([held.pending, waiting]);

    expect(same).toHaveBeenCalledOnce();
  });

  it('takes a nested lock for another person and frees every lock at the end', async () => {
    const { locked, request, run } = setup();
    const req = request();

    await run(
      [collectionLockKey('users')],
      () =>
        run(
          [user(1)],
          () => {
            expect(locked()).toEqual([collectionLockKey('users'), user(1)]);

            return Promise.resolve();
          },
          req,
        ),
      req,
    );

    expect(locked()).toEqual([]);
  });

  it('takes no further lock inside an open transaction', async () => {
    const { locked, request, run } = setup();
    const req = request();

    await run(
      [user(1)],
      async () => {
        (req as unknown as PayloadRequest).transactionID = 'open';
        await run([user(2)], () => Promise.resolve(expect(locked()).toEqual([user(1)])), req);
      },
      req,
    );
  });

  it('fails the operation when any of its locks is lost', async () => {
    const { run, values } = setup();

    await expect(
      run([collectionLockKey('users'), user(1)], () => {
        values.delete(user(1));

        return Promise.resolve();
      }),
    ).rejects.toMatchObject({ code: 'kv.lease-lost' });

    expect([...values.keys()]).toEqual([]);
  });

  it('keeps long names out of the key', () => {
    expect(lockKey({ loginName: 'x'.repeat(100_000) }).length).toBeLessThan(120);
    expect(lockKey({ loginName: 'a' })).not.toBe(lockKey({ loginName: 'b' }));
  });

  it.each(['sqlite', 'mongoose'])('shares the collection lock on %s', (name) => {
    expect(lockKey({ userId: 1 }, name)).toBe(collectionLockKey('users'));
    expect(lockKey({ loginName: 'a' }, name)).toBe(collectionLockKey('users'));
  });

  it('runs no more people at once than the pool has room for', async () => {
    const { run } = setup({ name: 'postgres', pool: { options: { max: 6 } } });
    let running = 0;
    let most = 0;

    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        run([user(index)], async () => {
          most = Math.max(most, ++running);
          await new Promise((resolve) => setImmediate(resolve));
          running--;
        }),
      ),
    );

    expect(most).toBe(2);
  });

  it('lets the holder of a lock finish while every slot belongs to someone waiting for it', async () => {
    const { request, run } = setup({ name: 'postgres', pool: { options: { max: 1 } } });
    const req = request();
    let nested: Promise<unknown> | undefined;

    await run(
      [user(1)],
      async () => {
        nested = run([], () => Promise.resolve());
        await run([user(2)], () => Promise.resolve(), req);
      },
      req,
    );

    await nested;
    const second = request();

    await expect(
      Promise.all([
        run([], () => run([user(1)], () => Promise.resolve('waited'), second), second),
        run([user(1)], () => Promise.resolve('held')),
      ]),
    ).resolves.toEqual(['waited', 'held']);
  });
});
