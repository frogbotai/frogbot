import { en } from '@payloadcms/translations/languages/en';
import type { Payload } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { installChangesRuntime } from '../../../../packages/frogbot/src/changes/runtime.js';
import type { RecordChange } from '../../../../packages/frogbot/src/changes/types.js';

type Person = {
  closed: boolean;
  events: string[][];
  got: string[];
  joined: number;
  left?: number;
  name: string;
  signedOut?: number;
};

const RECORDS = 6;
const settle = async (turns = 30) => {
  for (let turn = 0; turn < turns; turn++) await new Promise((resolve) => setImmediate(resolve));
};

function createRandom(seed: number) {
  let state = seed;

  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;

    return Math.floor((state / 2 ** 32) * below);
  };
}

const canRead = (name: string, { id, operation }: RecordChange) =>
  name.startsWith('none')
    ? false
    : name.startsWith('even')
      ? operation === 'delete' || Number(id) % 2 === 0
      : true;

function createServer(random: (below: number) => number) {
  const signedOut = new Set<string>();

  const payload = {
    authStrategies: [
      {
        name: 'test',
        authenticate: async ({ headers }: { headers: Headers }) => {
          const name = headers.get('x-person')!;
          const user = signedOut.has(name) ? null : { id: name, collection: 'users' };

          for (let turn = random(4); turn > 0; turn--) await settle(1);

          return { user };
        },
      },
    ],
    collections: {
      tasks: {
        config: {
          access: {
            read: ({ req }: { req: { user: { id: string } } }) =>
              req.user.id.startsWith('even')
                ? { even: { equals: true } }
                : !req.user.id.startsWith('none'),
          },
        },
      },
    },
    config: { i18n: { fallbackLanguage: 'en', supportedLanguages: { en } } },
    find: async ({ where }: { where: { id: { in: number[] } } }) => {
      await settle(random(3));

      return { docs: where.id.in.filter((id) => id % 2 === 0).map((id) => ({ id })) };
    },
    kv: {},
    logger: { error: vi.fn(), warn: vi.fn() },
  } as unknown as Payload;

  const db = {
    commitTransaction: async () => {},
    rollbackTransaction: async () => {},
  } as unknown as Parameters<typeof installChangesRuntime>[0]['db'];

  return { db, payload, runtime: installChangesRuntime({ db, payload }), signedOut };
}

async function play(seed: number) {
  const random = createRandom(seed);
  const { db, payload, runtime, signedOut } = createServer(random);
  const people: (Person & { leave: () => void })[] = [];
  const open = new Map<string, RecordChange[]>();
  const published: RecordChange[] = [];
  const commits: RecordChange[][] = [];
  let count = 0;

  const join = async () => {
    const name = `${['all', 'even', 'none'][random(3)]}-${people.length}`;
    const person = {
      closed: false,
      events: [] as string[][],
      got: [] as string[],
      joined: published.length,
      leave: () => {},
      name,
    };

    people.push(person);

    const unsubscribe = await runtime.subscribe({
      close: () => {
        person.closed = true;
        unsubscribe();
      },
      collections: null,
      headers: new Headers({ 'x-person': name }),
      send: (changes) => {
        const times = changes.map(({ updatedAt }) => updatedAt);

        person.events.push(times);
        person.got.push(...times);
      },
    });

    person.leave = unsubscribe;
  };

  const save = () => {
    const change: RecordChange = {
      collection: 'tasks',
      id: random(RECORDS),
      operation: (['create', 'update', 'delete'] as const)[random(3)],
      updatedAt: String(count++),
    };

    const transaction = random(3) ? undefined : `t${random(3)}`;

    runtime.record({ change, transactionID: transaction });

    if (transaction) open.set(transaction, [...(open.get(transaction) ?? []), change]);
    else {
      published.push(change);
      commits.push([change]);
    }
  };

  const end = async () => {
    const [transaction] = open.keys();

    if (!transaction) return;

    const changes = open.get(transaction)!;

    open.delete(transaction);

    if (random(3)) {
      published.push(...changes);
      commits.push(changes);
      await db.commitTransaction(transaction);
    } else await db.rollbackTransaction(transaction);
  };

  await join();

  for (let step = 0; step < 80; step++) {
    const person = people[random(people.length)];
    const action = random(20);

    if (action < 11) save();
    else if (action < 14) await end();
    else if (action < 17) await settle(random(6));
    else if (action === 17) await join();
    else if (action === 18 && person.signedOut === undefined) {
      person.signedOut = published.length;
      signedOut.add(person.name);
    } else if (action === 19 && person.left === undefined) {
      person.left = published.length;
      person.leave();
    }
  }

  await settle(200);

  return { errors: vi.mocked(payload.logger.error).mock.calls, commits, people, published };
}

describe('record changes runtime, with random saves, transactions, sign-outs and reconnects', () => {
  it.each(Array.from({ length: 150 }, (_, seed) => seed + 1))(
    'sends each person what they may read, once, in order and one event per save or commit (seed %i)',
    async (seed) => {
      const { commits, errors, people, published } = await play(seed);

      expect(errors).toEqual([]);

      for (const { closed, events, got, joined, left, name, signedOut } of people) {
        const mayGet = published.filter((change) => canRead(name, change));
        const order = mayGet.map(({ updatedAt }) => updatedAt);
        const owed = published
          .slice(joined)
          .filter((change) => canRead(name, change))
          .map(({ updatedAt }) => updatedAt);

        expect(got).toEqual(order.filter((time) => got.includes(time)));
        expect(new Set(got).size).toBe(got.length);

        const eventsOwed = commits
          .map((changes) => changes.filter((change) => canRead(name, change)))
          .map((changes) => changes.map(({ updatedAt }) => updatedAt))
          .filter(([first]) => got.includes(first));

        expect(events).toEqual(eventsOwed);

        if (signedOut !== undefined) {
          const after = new Set(published.slice(signedOut).map(({ updatedAt }) => updatedAt));

          expect(got.filter((time) => after.has(time))).toEqual([]);

          if (left === undefined && after.size) expect(closed).toBe(true);
        } else if (left === undefined) {
          expect(closed).toBe(false);
          expect(got.slice(-owed.length || got.length)).toEqual(owed);
        }
      }
    },
  );
});
