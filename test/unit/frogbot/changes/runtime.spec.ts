import { en } from '@payloadcms/translations/languages/en';
import type { Payload } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import {
  type ChangesSubscriber,
  installChangesRuntime,
} from '../../../../packages/frogbot/src/changes/runtime.js';
import type { RecordChange } from '../../../../packages/frogbot/src/changes/types.js';

type Read = () => boolean | Promise<boolean>;

type Person = { closed: number; events: RecordChange[][]; subscriber: ChangesSubscriber };

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
};

const change = (
  id: number | string,
  operation: RecordChange['operation'] = 'update',
): RecordChange => ({
  collection: 'tasks',
  id,
  operation,
  updatedAt: '2026-01-01T00:00:00.000Z',
});

function createRuntime({ read = () => true }: { read?: Read } = {}) {
  const signedOut = new Set<string>();
  const signIns: string[] = [];
  const error = vi.fn();
  let gate: Promise<void> = Promise.resolve();

  const payload = {
    authStrategies: [
      {
        name: 'test',
        authenticate: async ({ headers }: { headers: Headers }) => {
          const name = headers.get('x-person')!;

          signIns.push(name);

          const user = signedOut.has(name) ? null : { id: name, collection: 'users' };

          await gate;

          return { user };
        },
      },
    ],
    collections: { tasks: { config: { access: { read } } } },
    config: { i18n: { fallbackLanguage: 'en', supportedLanguages: { en } } },
    kv: {},
    logger: { error, warn: vi.fn() },
  } as unknown as Payload;

  const db = {
    commitTransaction: async () => {},
    rollbackTransaction: async () => {},
  } as unknown as Parameters<typeof installChangesRuntime>[0]['db'];

  const runtime = installChangesRuntime({ db, payload });

  const record = (next: RecordChange, transactionID: number | string | null = null) =>
    runtime.record({ change: next, transactionID });

  const join = async (name: string): Promise<Person> => {
    const person: Person = {
      closed: 0,
      events: [],
      subscriber: {
        close: () => {
          person.closed += 1;
          leave();
        },
        collections: null,
        headers: new Headers({ 'x-person': name }),
        send: (changes) => person.events.push(changes),
      },
    };

    const leave = await runtime.subscribe(person.subscriber);

    return person;
  };

  const hold = () => {
    let release = () => {};

    gate = new Promise((resolve) => {
      release = resolve;
    });

    return () => release();
  };

  return { db, error, hold, join, record, signedOut, signIns };
}

const ids = (changes: RecordChange[]) => changes.map(({ id }) => id);

describe('record changes runtime', () => {
  it('signs each person in once per batch, not once per change', async () => {
    const { hold, join, record, signIns } = createRuntime();
    const people = [await join('ann'), await join('ben'), await join('cat')];
    const release = hold();

    record(change(1));
    await settle();

    expect(signIns).toHaveLength(3);

    for (let id = 2; id <= 100; id++) record(change(id));

    release();
    await settle();

    expect(signIns).toHaveLength(6);

    for (const { events } of people) {
      expect(events.map(ids)).toEqual(Array.from({ length: 100 }, (_, index) => [index + 1]));
    }
  });

  it('lets a save in while it signs a crowd in, and sends the save with the next batch', async () => {
    const { join, record, signIns } = createRuntime();
    const people = await Promise.all(Array.from({ length: 100 }, (_, index) => join(`p${index}`)));

    for (let id = 1; id <= 4; id++) {
      record(change(id));
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(signIns.length).toBeLessThan(100);

    await settle();

    expect(signIns).toHaveLength(200);

    for (const { events } of people) expect(events.map(ids)).toEqual([[1], [2], [3], [4]]);
  });

  it('keeps every change to one record, in order, up to its delete', async () => {
    const { hold, join, record } = createRuntime();
    const ann = await join('ann');
    const release = hold();

    record(change('first'));
    await settle();

    record(change('same', 'create'));
    record(change('same'));
    record(change('same', 'delete'));

    release();
    await settle();

    expect(ann.events.flat().map(({ id, operation }) => [id, operation])).toEqual([
      ['first', 'update'],
      ['same', 'create'],
      ['same', 'update'],
      ['same', 'delete'],
    ]);
  });

  it('sends nothing more to a person who signed out while a batch was being sent', async () => {
    const { hold, join, record, signedOut } = createRuntime();
    const ann = await join('ann');
    const ben = await join('ben');
    const release = hold();

    record(change(1));
    await settle();

    signedOut.add('ann');
    record(change(2));
    record(change(3));

    release();
    await settle();

    expect(ann.events.map(ids)).toEqual([[1]]);
    expect(ann.closed).toBe(1);
    expect(ben.events.map(ids)).toEqual([[1], [2], [3]]);
  });

  it("closes a person's stream when their batch fails, so their page fetches again", async () => {
    let failing = true;
    const { error, join, record } = createRuntime({
      read: () => {
        if (failing) throw new Error('The database is away.');

        return true;
      },
    });

    const ann = await join('ann');

    record(change(1));
    await settle();

    expect(ann.closed).toBe(1);
    expect(error).toHaveBeenCalledOnce();

    failing = false;

    const again = await join('ann');

    record(change(2));
    await settle();

    expect(again.events.map(ids)).toEqual([[2]]);
  });

  it('logs a stream that fails to send and still reaches a crowd', async () => {
    const { error, join, record } = createRuntime();
    const broken = await join('broken');
    const people = await Promise.all(Array.from({ length: 200 }, (_, index) => join(`p${index}`)));
    const unhandled = vi.fn();

    broken.subscriber.send = () => {
      throw new Error('The stream is gone.');
    };

    process.on('unhandledRejection', unhandled);

    record(change(1));
    await settle();
    await settle();

    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();

    for (const { events } of people) expect(events.map(ids)).toEqual([[1]]);
  });

  it('holds a transaction until it commits and drops one that rolls back', async () => {
    const { db, join, record } = createRuntime();
    const ann = await join('ann');

    record(change(1), 'kept');
    record(change(2), 'dropped');
    record(change(3), 'kept');
    await settle();

    expect(ann.events).toEqual([]);

    await db.rollbackTransaction('dropped');
    await db.commitTransaction('kept');
    await settle();

    expect(ann.events.map(ids)).toEqual([[1, 3]]);
  });

  it('starts sending a single save at once and keeps one event per save or transaction', async () => {
    const { db, hold, join, record, signIns } = createRuntime();
    const ann = await join('ann');
    const release = hold();

    record(change(1));
    await Promise.resolve();

    expect(signIns).toEqual(['ann']);

    record(change(2), 'both');
    record(change(3), 'both');
    record(change(4));
    await db.commitTransaction('both');
    release();
    await settle();

    expect(ann.events.map(ids)).toEqual([[1], [4], [2, 3]]);
    expect(signIns).toHaveLength(2);
  });

  it('sends a change whose request holds no real transaction id', async () => {
    const { join, record } = createRuntime();
    const ann = await join('ann');

    record(change(1), {} as string);
    await settle();

    expect(ann.events.map(ids)).toEqual([[1]]);
  });

  it('is still there when a dev server loads its module again', async () => {
    const payload = {} as Payload;
    const db = { commitTransaction: vi.fn(), rollbackTransaction: vi.fn() };
    const runtime = installChangesRuntime({ db: db as never, payload });

    vi.resetModules();

    const reloaded = await import('../../../../packages/frogbot/src/changes/runtime.js');

    expect(reloaded.getChangesRuntime(payload)).toBe(runtime);
  });
});
