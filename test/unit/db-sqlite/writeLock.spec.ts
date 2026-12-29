import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nextTick } from 'node:process';
import { setImmediate } from 'node:timers/promises';

import { drizzle } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installWriteLock } from '../../../packages/db-sqlite/src/writeLock.js';

type Client = Parameters<typeof installWriteLock>[0]['client'];

const TIMEOUT = 5000;

const createClient = (url: string): Client => drizzle({ connection: { url } }).$client;

let client: Client;
let directory: string;
let turns = 0;
let counting = false;

async function countTurns() {
  while (counting) {
    await setImmediate();
    turns += 1;
  }
}

function advanceClockPerRead(ms: number) {
  let now = performance.now();

  vi.spyOn(performance, 'now').mockImplementation(() => (now += ms));
}

const install = (target: Client, wal = true) =>
  installWriteLock({
    client: target,
    pragmas: [],
    timeout: TIMEOUT,
    wal,
  });

const read = (db: Pick<Client, 'execute'> = client) => db.execute('select count(*) as n from rows');

const add = (value: string, db: Pick<Client, 'execute'> = client) =>
  db.execute({ sql: 'insert into rows (value) values (?)', args: [value] });

async function readInARow(times: number) {
  for (let index = 0; index < times; index += 1) await read();
}

async function readAndAdd(times: number) {
  for (let index = 0; index < times; index += 1) {
    await read();
    await add(`Row ${index}`);
  }
}

function startBulk() {
  let done = 0;

  const finished = Promise.all(
    Array.from({ length: 1000 }, async (_, index) => {
      await read();
      await read();
      await add(`Row ${index}`);
      await read();
      done += 1;
    }),
  );

  return { done: () => done, finished };
}

const values = async () =>
  (await client.execute('select value from rows order by id')).rows.map(({ value }) => value);

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'frogbot-write-lock-'));
  client = createClient(`file:${join(directory, 'lock.db')}`);
  await client.execute('pragma journal_mode = wal');
  await client.execute('create table rows (id integer primary key, value text)');
  install(client);
  counting = true;
  turns = 0;
  void countTurns();
});

afterEach(async () => {
  counting = false;
  vi.restoreAllMocks();
  vi.useRealTimers();
  await setImmediate();
  client.close();
  await rm(directory, { recursive: true, force: true });
});

describe('event loop turns during a long run of statements', () => {
  it('lets the loop turn while one caller reads and writes in a row', async () => {
    advanceClockPerRead(5);

    await readAndAdd(50);

    expect(turns).toBeGreaterThanOrEqual(20);
  });

  it('lets the loop turn while an import goes through nextTick between statements', async () => {
    advanceClockPerRead(5);

    for (let index = 0; index < 200; index += 1) {
      await read();
      await new Promise<void>((resolve) => nextTick(resolve));
    }

    expect(turns).toBeGreaterThanOrEqual(10);
  });

  it('lets the loop turn while a transaction writes in a row', async () => {
    const transaction = await client.transaction('write');

    advanceClockPerRead(5);

    for (let index = 0; index < 50; index += 1) await add(`Row ${index}`, transaction);

    await transaction.commit();

    expect(turns).toBeGreaterThanOrEqual(10);
  });

  it('runs a short request in one go', async () => {
    advanceClockPerRead(1);
    turns = 0;

    for (let index = 0; index < 20; index += 1) await read();

    expect(turns).toBe(0);
  });

  it('runs a short request in one go while a bulk waits for its next turn', async () => {
    advanceClockPerRead(1);

    const bulk = startBulk();

    await setImmediate();

    const before = turns;

    await readInARow(10);

    expect(turns).toBe(before);

    await bulk.finished;
  });

  it('runs a short transaction in one go', async () => {
    advanceClockPerRead(0.5);
    turns = 0;

    const transaction = await client.transaction('write');

    for (let index = 0; index < 5; index += 1) await add(`Row ${index}`, transaction);

    await transaction.commit();

    expect(turns).toBe(0);
  });

  it('serves a newcomer long before a bulk of a thousand is done', async () => {
    advanceClockPerRead(5);

    const bulk = startBulk();

    for (let turn = 0; turn < 10; turn += 1) await setImmediate();

    const before = turns;

    await readInARow(40);

    expect(turns - before).toBeLessThan(40);
    expect(bulk.done()).toBeLessThan(200);

    counting = false;
    await bulk.finished;
  });

  it('serves a request that arrives right behind a bulk long before the bulk is done', async () => {
    advanceClockPerRead(5);

    const bulk = new Promise<ReturnType<typeof startBulk>>((resolve) => {
      setTimeout(() => resolve(startBulk()), 1);
    });

    await new Promise<void>((resolve) => {
      setTimeout(() => resolve(readInARow(40)), 1);
    });

    const { done, finished } = await bulk;

    expect(done()).toBeLessThan(200);

    await finished;
  });

  it('finishes the records of a bulk it began before it begins others', async () => {
    let open = 0;
    let most = 0;

    advanceClockPerRead(5);

    await Promise.all(
      Array.from({ length: 1000 }, async () => {
        await read();
        open += 1;
        most = Math.max(most, open);
        await readInARow(3);
        open -= 1;
      }),
    );

    expect(most).toBeLessThan(50);
  });

  it('finishes a long request while every turn brings new ones', async () => {
    let finished = false;

    advanceClockPerRead(5);

    const long = readAndAdd(50).then(() => {
      finished = true;
    });

    const newcomers: Promise<unknown>[] = [];

    while (!finished && newcomers.length < 200) {
      await setImmediate();

      newcomers.push(Promise.all(Array.from({ length: 20 }, () => readAndAdd(3))));
    }

    await Promise.all([long, ...newcomers]);

    expect(newcomers.length).toBeLessThan(150);
  });

  it('lets nobody insert between a read and the insert that depends on it', async () => {
    const append = async () => {
      const { rows } = await client.execute('select max(id) as last from rows');

      await client.execute("update rows set value = value || '' where id = 0");
      await read();
      await add(`After ${rows[0].last}`);
      await read();
    };

    advanceClockPerRead(5);

    const long = (async () => {
      for (let index = 0; index < 200; index += 1) await append();
    })();

    const others: Promise<void>[] = [];

    for (let turn = 0; turn < 50; turn += 1) {
      await setImmediate();
      others.push(append());
    }

    await Promise.all([long, ...others]);

    const saved = await values();

    expect(new Set(saved).size).toBe(saved.length);
  });

  it('never shows other requests a record between two of its writes', async () => {
    const seen = new Set<number>();
    let watching = true;

    advanceClockPerRead(10);

    const watcher = (async () => {
      while (watching) {
        await setImmediate();

        const { rows } = await client.execute(
          "select count(*) filter (where value = 'main') - count(*) filter (where value = 'child') as n from rows",
        );

        seen.add(Number(rows[0].n));
      }
    })();

    await Promise.all(
      Array.from({ length: 100 }, async () => {
        await read();
        await add('main');
        await add('child');
        await read();
      }),
    );

    watching = false;
    await watcher;

    expect([...seen]).toEqual([0]);
  });
});

describe('a transaction whose statements wait for a turn', () => {
  it('saves the statements issued before its commit, in order', async () => {
    const transaction = await client.transaction('write');

    advanceClockPerRead(5);

    const issued = Array.from({ length: 100 }, (_, index) => add(`Row ${index}`, transaction));

    await setImmediate();
    await transaction.commit();
    await Promise.all(issued);

    expect(await values()).toEqual(Array.from({ length: 100 }, (_, index) => `Row ${index}`));
  });

  it('discards the statements issued before its rollback without failing them', async () => {
    const transaction = await client.transaction('write');

    advanceClockPerRead(5);

    const issued = Array.from({ length: 100 }, (_, index) => add(`Row ${index}`, transaction));

    await issued[50];
    await transaction.rollback();

    await expect(Promise.all(issued)).resolves.toHaveLength(100);
    expect(await values()).toEqual([]);
  });

  it('rejects a statement issued after its commit', async () => {
    const transaction = await client.transaction('write');

    advanceClockPerRead(5);

    const committed = transaction.commit();

    await expect(add('Late', transaction)).rejects.toThrow('The transaction is closed');

    await committed;
  });

  it('does not wait without WAL, where it could lock readers out', async () => {
    client.close();
    client = createClient(`file:${join(directory, 'journal.db')}`);
    await client.execute('create table rows (id integer primary key, value text)');
    install(client, false);

    const transaction = await client.transaction('write');

    advanceClockPerRead(5);
    turns = 0;

    for (let index = 0; index < 50; index += 1) await add(`Row ${index}`, transaction);

    await transaction.commit();

    expect(turns).toBe(0);
  });

  it('hides its rows from reads on the client until it commits', async () => {
    const seen = new Set<number>();
    const transaction = await client.transaction('write');

    advanceClockPerRead(5);

    const writing = (async () => {
      for (let index = 0; index < 50; index += 1) await add(`Row ${index}`, transaction);
    })();

    for (let index = 0; index < 20; index += 1) {
      await setImmediate();
      seen.add((await values()).length);
    }

    await writing;
    await transaction.commit();

    expect([...seen]).toEqual([0]);
    expect(await values()).toHaveLength(50);
  });
});

describe('writeLockTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });

  it('keeps a write waiting while the transaction ahead keeps running statements', async () => {
    const transaction = await client.transaction('write');
    const queued = add('Queued');

    for (let step = 0; step < 5; step += 1) {
      await vi.advanceTimersByTimeAsync(TIMEOUT - 1);
      await add(`Row ${step}`, transaction);
    }

    await transaction.commit();
    await queued;

    expect(await values()).toEqual(['Row 0', 'Row 1', 'Row 2', 'Row 3', 'Row 4', 'Queued']);
  });

  it('keeps the last write in a long line waiting while the line moves', async () => {
    const order: number[] = [];

    const line = Array.from({ length: 5 }, async (_, index) => {
      const transaction = await client.transaction('write');

      await vi.advanceTimersByTimeAsync(TIMEOUT - 1);
      order.push(index);
      await transaction.commit();
    });

    await Promise.all(line);

    expect(order).toEqual([0, 1, 2, 3, 4]);
  });

  it('fails a write that waits on its own transaction', async () => {
    const transaction = await client.transaction('write');

    await add('First', transaction);

    const detached = add('Detached').then(
      () => undefined,
      (error: Error) => error.message,
    );

    await vi.advanceTimersByTimeAsync(TIMEOUT + 1);
    await setImmediate();

    expect(await detached).toMatch(
      /^SQLite write waited \d+ ms for the write lock.*`writeLockTimeout` is 5000 ms.*ran without `req` while a transaction was open/,
    );

    await transaction.commit();
    await add('After');

    expect(await values()).toEqual(['First', 'After']);
  });
});

it('leaves a remote client alone', () => {
  const execute = () => Promise.reject(new Error('[test] remote'));
  const remote = { protocol: 'http', execute } as unknown as Client;

  install(remote);

  expect(remote.execute).toBe(execute);
});
