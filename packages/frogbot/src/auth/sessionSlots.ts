import type { Payload } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import type { KV } from '../kv/types.js';
import { isSignInCollection } from './signIn/isSignInCollection.js';

/** How many of a collection's session operations run at once in this process. The rest wait in order. */
export type SessionSlots = { free: number; waiting: (() => void)[] };

type Pool = { options?: { max?: number } };

const queues = new WeakMap<KV, Map<string, SessionSlots>>();

const CONNECTIONS_PER_OPERATION = 3;

/**
 * How many session operations of one collection fit in the Postgres pool with the connections each
 * can need: its own transaction, a transaction a hook opens outside it, and a query outside both.
 * All sign-in collections share the pool, and each runs at least one. Other databases have no such
 * pool, and share the collection's lock.
 */
export function sessionLimit({ db, collections }: Pick<Payload, 'db' | 'collections'>): number {
  if (db.name !== 'postgres') return Infinity;

  const { pool, drizzle } = db as { pool?: Pool; drizzle?: { $client?: Pool } };
  const max = (pool ?? drizzle?.$client)?.options?.max ?? 0;
  const sharing = Object.values(collections).filter(({ config }) => isSignInCollection(config));

  return Math.max(1, Math.floor(max / CONNECTIONS_PER_OPERATION / Math.max(1, sharing.length)));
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
