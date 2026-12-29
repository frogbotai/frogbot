import { EventEmitter } from 'node:events';

import type { PostgresAdapter } from '@frogbotai/db-postgres';
import { describe, expect, it, vi } from 'vitest';

import { postgresAdapter } from '../../../packages/db-postgres/src/index';

type PG = PostgresAdapter['pg'];

class StubPool extends EventEmitter {
  constructor(readonly options: unknown) {
    super();
  }
}

function setup() {
  const warn = vi.fn();
  const pg = { Client: class {}, Pool: StubPool } as unknown as PG;
  const adapter = postgresAdapter({ pg, pool: {} });

  const database = adapter.init({
    payload: { config: { collections: [], globals: [] }, logger: { warn } },
  } as never);

  return { database, pg, warn };
}

describe('a Postgres connection the database closes', () => {
  it('is logged once, without the client, whether it was idle or in use', () => {
    const { database, warn } = setup();
    const pool = new database.pg.Pool({ max: 2 });
    const client = new EventEmitter();
    const closed = Object.assign(new Error('terminating connection'), { client, code: '57P01' });

    pool.emit('connect', client);
    client.emit('error', closed);
    client.emit('error', new Error('Connection terminated unexpectedly'));
    pool.emit('error', closed, client);

    expect(warn.mock.calls).toEqual([
      [
        '[frogbot] Lost a Postgres connection: terminating connection. The next query opens a new one.',
      ],
    ]);
  });

  it('gets one listener per pool and per connection, on the pg package the app passed', () => {
    const { database, pg } = setup();
    const pool = new database.pg.Pool({ max: 2 });
    const [first, second] = [new EventEmitter(), new EventEmitter()];

    pool.emit('connect', first);
    pool.emit('connect', second);

    expect(pool).toBeInstanceOf(StubPool);
    expect(pool.options).toEqual({ max: 2 });
    expect(database.pg.Client).toBe(pg.Client);
    expect(pg.Pool).toBe(StubPool);
    expect(pool.listenerCount('error')).toBe(1);
    expect(first.listenerCount('error')).toBe(1);
    expect(second.listenerCount('error')).toBe(1);
  });
});
