import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import { frogbotError } from '../errors/catalog.js';
import { isFrogBotError } from '../errors/FrogBotError.js';
import { runKVLock } from '../kv/lock.js';
import type { KV, KVLockCallback } from '../kv/types.js';

/** Aborts when any of its locks is lost. `acquire` waits for another lock and holds it until the operation ends. */
export type SessionLease = {
  signal: AbortSignal;
  keys: Set<string>;
  acquire: (key: string) => Promise<void>;
};

const sessionKey = (...parts: string[]) => `auth:session:${JSON.stringify(parts)}`;

/** The lock around creating or discarding a user. Take it before a user's own lock, never after. */
export const collectionLockKey = (collectionSlug: string) => sessionKey(collectionSlug);

/**
 * The lock around one user's `sessions`, or around a login name nobody has. SQLite has one writer, so everyone shares
 * the collection's lock there, which waits longer than a write does.
 */
export function userLockKey({
  req,
  collectionSlug,
  ...user
}: {
  req: { payload: { db: { name: string } } };
  collectionSlug: string;
} & ({ userId: string | number } | { loginName: string })): string {
  if (req.payload.db.name === 'sqlite') return collectionLockKey(collectionSlug);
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
  fn,
}: {
  kv: KV;
  key: string;
  fn: KVLockCallback<T>;
}): Promise<T> {
  const deadline = Date.now() + 30_000;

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

/** Runs `fn` while holding `keys`, taken in order, and every lock `fn` acquires, until `fn` settles. */
export async function holdSessionLocks<T>({
  kv,
  keys,
  fn,
}: {
  kv: KV;
  keys: Iterable<string>;
  fn: (lease: SessionLease) => Promise<T>;
}): Promise<T> {
  const lost = new AbortController();
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });

  const entries = new Map<string, Promise<void>>();
  const locks: Promise<void>[] = [];

  const acquire = (key: string): Promise<void> => {
    const entry = entries.get(key);
    if (entry) return entry;

    const entering = new Promise<void>((resolve, reject) => {
      const lock = withSessionLock({
        kv,
        key,
        fn: async ({ signal }) => {
          signal.addEventListener('abort', () => lost.abort(signal.reason), { once: true });
          resolve();
          await finished;
        },
      });

      void lock.catch(reject);
      locks.push(lock);
    });

    entries.set(key, entering);

    return entering;
  };

  const errors = new Set<unknown>();
  const held = new Set<string>();
  let value: T | undefined;

  try {
    const lease: SessionLease = {
      signal: lost.signal,
      keys: held,
      acquire: async (key) => {
        await acquire(key);
        held.add(key);
      },
    };

    for (const key of keys) await lease.acquire(key);

    value = await fn(lease);
  } catch (error) {
    errors.add(error);
  }

  finish();

  for (const lock of await Promise.allSettled(locks)) {
    if (lock.status === 'rejected') errors.add(lock.reason);
  }

  if (errors.size > 1) throw new AggregateError(errors, 'Session operation failed.');
  if (errors.size === 1) throw [...errors][0];

  return value as T;
}
