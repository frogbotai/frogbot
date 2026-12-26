import type { Payload } from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  sessionLimit,
  takeSessionSlot,
} from '../../../../packages/frogbot/src/auth/sessionSlots.js';

const limit = (db: object, signIns = 1) =>
  sessionLimit({
    db,
    collections: Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [
        `people-${index}`,
        { config: { custom: { frogbot: { signInCollection: index < signIns } } } },
      ]),
    ),
  } as unknown as Pick<Payload, 'db' | 'collections'>);

const postgres = (max?: number) => ({ name: 'postgres', pool: { options: { max } } });

describe('session slots', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses a third of the Postgres pool, shared by every sign-in collection, and at least one', () => {
    expect([1, 2, 3, 5, 6, 10, 30].map((max) => limit(postgres(max)))).toEqual([
      1, 1, 1, 1, 2, 3, 10,
    ]);

    expect([1, 2, 3, 5].map((signIns) => limit(postgres(30), signIns))).toEqual([10, 5, 3, 2]);
    expect(limit(postgres(10), 5)).toBe(1);
  });

  it('reads the pool of an adapter that keeps it in its client, and runs one at a time without one', () => {
    expect(limit({ name: 'postgres', drizzle: { $client: { options: { max: 12 } } } })).toBe(4);
    expect(limit(postgres())).toBe(1);
    expect(limit({ name: 'postgres' })).toBe(1);
    expect(limit({ name: 'sqlite' })).toBe(Infinity);
    expect(limit({ name: 'mongoose' })).toBe(Infinity);
  });

  it('serves waiters in order and frees each slot', async () => {
    const slots = { free: 1, waiting: [] };
    const order: number[] = [];

    await Promise.all(
      [1, 2, 3, 4].map(async (turn) => {
        const leave = await takeSessionSlot(slots, 1_000);
        order.push(turn);
        await Promise.resolve();
        leave();
      }),
    );

    expect(order).toEqual([1, 2, 3, 4]);
    expect(slots).toEqual({ free: 1, waiting: [] });
  });

  it('answers 409 after the timeout and loses no slot', async () => {
    vi.useFakeTimers();
    const slots = { free: 1, waiting: [] };
    const leave = await takeSessionSlot(slots, 1_000);
    const late = takeSessionSlot(slots, 1_000).catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(await late).toMatchObject({ code: 'kv.lock-held', status: 409 });

    leave();

    expect(slots).toEqual({ free: 1, waiting: [] });
  });
});
