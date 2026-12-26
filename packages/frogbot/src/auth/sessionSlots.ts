import type { Payload } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import type { KV } from '../kv/types.js';
import { isSignInCollection } from './signIn/isSignInCollection.js';

/** How many of a collection's session operations run at once in this process. The rest wait in order. */
export type SessionSlots = { free: number; waiting: (() => void)[] };

type Pool = { options?: { max?: number } };

const queues = new WeakMap<KV, Map<string, SessionSlots>>();

/**
 * A session operation holds a database connection, and its hooks can need more. On Postgres, all
 * sign-in collections together get a third of the pool, and each at least one operation, so those
 * hooks find a free connection. Other databases have no such pool, and share the collection's lock.
 */
export function sessionLimit({ db, collections }: Pick<Payload, 'db' | 'collections'>): number {
  if (db.name !== 'postgres') return Infinity;

  const { pool, drizzle } = db as { pool?: Pool; drizzle?: { $client?: Pool } };
  const max = (pool ?? drizzle?.$client)?.options?.max ?? 0;
  const sharing = Object.values(collections).filter(({ config }) => isSignInCollection(config));

  return Math.max(1, Math.floor(max / 3 / Math.max(1, sharing.length)));
}

export function sessionSlots({
  kv,
  collectionSlug,
  payload,
}: {
  kv: KV;
  collectionSlug: string;
  payload: Payload;
}): SessionSlots {
  const queue = queues.get(kv) ?? new Map<string, SessionSlots>();
  queues.set(kv, queue);

  const slots = queue.get(collectionSlug) ?? { free: sessionLimit(payload), waiting: [] };
  queue.set(collectionSlug, slots);

  return slots;
}

/** Waits for a slot, first come first served, and answers with the function that gives it back. */
export async function takeSessionSlot(slots: SessionSlots, timeout: number): Promise<() => void> {
  if (slots.free > 0) slots.free--;
  else {
    await new Promise<void>((resolve, reject) => {
      const enter = () => {
        clearTimeout(timer);
        resolve();
      };

      const timer = setTimeout(() => {
        slots.waiting.splice(slots.waiting.indexOf(enter), 1);
        reject(frogbotError('kv.lock-held'));
      }, timeout);

      slots.waiting.push(enter);
    });
  }

  return () => {
    const next = slots.waiting.shift();
    if (next) next();
    else slots.free++;
  };
}
