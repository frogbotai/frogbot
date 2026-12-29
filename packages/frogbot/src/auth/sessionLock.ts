import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import { frogbotError } from '../errors/catalog.js';
import { isFrogBotError } from '../errors/isFrogBotError.js';
import { runKVLock } from '../kv/lock.js';
import type { KV, KVLockCallback } from '../kv/types.js';
import { type SessionSlots, takeSessionSlot } from './sessionSlots.js';

const WAIT = 30_000;

/**
 * Aborts when any of its locks is lost. `acquire` waits for another lock and holds it until the
 * operation ends. It gives the operation's slot back while it waits, so the lock's holder can use it.
 */
export type SessionLease = {
  signal: AbortSignal;
  keys: Set<string>;
  acquire: (key: string) => Promise<void>;
};

const sessionKey = (...parts: string[]) => `auth:session:${JSON.stringify(parts)}`;

/** The lock around creating or discarding a user. Take it before a user's own lock, never after. */
export const collectionLockKey = (collectionSlug: string) => sessionKey(collectionSlug);

/**
 * Whether a collection's users each have their own lock. Only Postgres queues writes to one row, so
 * login hooks of different people can overlap there. SQLite and MongoDB can fail the second write.
 */
export const hasUserLocks = (req: { payload: { db: { name: string } } }) =>
  req.payload.db.name === 'postgres';

/** The lock around one user's `sessions`, or around a login name nobody has. */
export function userLockKey({
  req,
  collectionSlug,
  ...user
}: {
  req: { payload: { db: { name: string } } };
  collectionSlug: string;
} & ({ userId: string | number } | { loginName: string })): string {
  if (!hasUserLocks(req)) return collectionLockKey(collectionSlug);
  if ('userId' in user) return sessionKey(collectionSlug, String(user.userId));

  return sessionKey(
    collectionSlug,
    'name',
    createHash('sha256').update(user.loginName).digest('hex'),
  );
}

async function withSessionLock<T>({
  kv,
  key,
  timeout,
  fn,
}: {
  kv: KV;
  key: string;
  timeout: number;
  fn: KVLockCallback<T>;
}): Promise<T> {
  const deadline = Date.now() + timeout;

  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw frogbotError('kv.lock-held');
    const wait = new AbortController();
    let occupied: unknown;
    try {
      occupied = await Promise.race([
        kv.get(key),
        setTimeout(remaining, undefined, { signal: wait.signal, ref: false }).then(() => {
          throw frogbotError('kv.lock-held');
        }),
      ]);
    } finally {
      wait.abort();
    }

    if (occupied) {
      await setTimeout(50);
      continue;
    }

    let pending: Promise<T> | undefined;
    let releasing: Promise<boolean> | undefined;
    try {
      return await runKVLock({
        key,
        ttl: 30_000,
        kv: {
          acquireLock: (key, ttl) => kv.acquireLock(key, ttl),
          extendLock: (lock, ttl) => kv.extendLock(lock, ttl),
          releaseLock: (lock) => {
            releasing = (async () => {
              await pending?.catch(() => undefined);

              return kv.releaseLock(lock);
            })();

            return releasing;
          },
        },
        fn: (args) => {
          pending = Promise.resolve().then(() => fn(args));

          return pending;
        },
      });
    } catch (error) {
      const errors = new Set([error]);

      await pending?.catch((failure: unknown) => {
        errors.add(failure);
      });

      await releasing?.catch((failure: unknown) => {
        errors.add(failure);
      });

      if (errors.size > 1) {
        throw new AggregateError(errors, 'Session operation failed.');
      }

      if (pending || !isFrogBotError(error, 'kv.lock-held') || Date.now() >= deadline) {
        throw error;
      }

      await setTimeout(50);
    }
  }
}

/**
 * Runs `fn` while holding `keys`, taken in order, one of `slots`, and every lock `fn` acquires,
 * until `fn` settles. It waits 30 seconds in all.
 */
export async function holdSessionLocks<T>({
  kv,
  keys,
  slots,
  fn,
}: {
  kv: KV;
  keys: Iterable<string>;
  slots: SessionSlots;
  fn: (lease: SessionLease) => Promise<T>;
}): Promise<T> {
  const lost = new AbortController();
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });

  const held = new Set<string>();
  const locks: Promise<void>[] = [];
  let remaining = WAIT;
  let leaveSlot: (() => void) | undefined;
  let turn = Promise.resolve();
  let done = false;

  const waiting = async <R>(wait: (timeout: number) => Promise<R>) => {
    const started = Date.now();
    try {
      return await wait(remaining);
    } finally {
      remaining = Math.max(0, remaining - (Date.now() - started));
    }
  };

  const lock = (key: string) =>
    waiting(
      (timeout) =>
        new Promise<void>((resolve, reject) => {
          const holding = withSessionLock({
            kv,
            key,
            timeout,
            fn: async ({ signal }) => {
              signal.addEventListener('abort', () => lost.abort(signal.reason), { once: true });
              held.add(key);
              resolve();
              await finished;
            },
          });

          void holding.catch(reject);
          locks.push(holding);
        }),
    );

  const leave = () => {
    leaveSlot?.();
    leaveSlot = undefined;
  };

  const enter = async () => {
    leaveSlot = await waiting((timeout) => takeSessionSlot(slots, timeout));
    if (done) leave();
  };

  const acquire = async (key: string) => {
    if (held.has(key)) return;
    leave();

    try {
      await lock(key);
    } finally {
      await enter();
    }
  };

  const errors = new Set<unknown>();
  let value: T | undefined;

  try {
    for (const key of keys) if (!held.has(key)) await lock(key);

    await enter();

    value = await fn({
      signal: lost.signal,
      keys: held,
      acquire: (key) => {
        const acquired = turn.then(() => acquire(key));
        turn = acquired.catch(() => undefined);

        return acquired;
      },
    });
  } catch (error) {
    errors.add(error);
  }

  done = true;
  leave();
  finish();

  for (const lock of await Promise.allSettled(locks)) {
    if (lock.status === 'rejected') errors.add(lock.reason);
  }

  if (errors.size > 1) throw new AggregateError(errors, 'Session operation failed.');
  if (errors.size === 1) throw [...errors][0];

  return value as T;
}
