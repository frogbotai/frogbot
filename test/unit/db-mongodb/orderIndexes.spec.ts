import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import { describe, expect, it, vi } from 'vitest';

import { installOrderIndexes } from '../../../packages/db-mongodb/src/orderIndexes.js';

const LIST = { _order: 1, createdAt: -1 };
const LAST = { _order: 1, createdAt: 1 };

async function connect({
  adapter = {},
  autoIndex = true,
  collection = {},
  createIndex = vi.fn().mockResolvedValue('created'),
  schemaAutoIndex,
}: {
  adapter?: Partial<MongooseAdapter>;
  autoIndex?: boolean;
  collection?: { orderable?: boolean; timestamps?: boolean; trash?: boolean };
  createIndex?: ReturnType<typeof vi.fn>;
  schemaAutoIndex?: boolean;
} = {}) {
  const warn = vi.fn();

  const database = {
    connect: async () => {},
    connection: { get: () => autoIndex },
    payload: {
      config: { collections: [{ slug: 'tasks', orderable: true, trash: true, ...collection }] },
      logger: { warn },
    },
    collections: { tasks: { collection: { createIndex }, schema: { get: () => schemaAutoIndex } } },
    ...adapter,
  } as unknown as MongooseAdapter;

  installOrderIndexes(database);
  await database.connect!();

  return { keys: createIndex.mock.calls.map(([key]) => key), warn };
}

describe('manual order indexes on MongoDB', () => {
  it('cover the list sort and the search for the last position', async () => {
    expect((await connect()).keys).toEqual([LAST, LIST]);
  });

  it('leave lists alone in a collection without a trash, where a rare filter would get slower', async () => {
    expect((await connect({ collection: { trash: false } })).keys).toEqual([LAST]);
  });

  it('are left out of a collection without a manual order', async () => {
    expect((await connect({ collection: { orderable: false } })).keys).toEqual([]);
  });

  it('break ties by id when the collection has no timestamps', async () => {
    expect((await connect({ collection: { timestamps: false } })).keys).toEqual([
      { _order: 1, _id: 1 },
      { _order: 1, _id: -1 },
    ]);
  });

  it('follow autoIndex, unless ensureIndexes asks for every index', async () => {
    expect((await connect({ autoIndex: false })).keys).toEqual([]);
    expect((await connect({ schemaAutoIndex: false })).keys).toEqual([]);

    expect((await connect({ autoIndex: false, adapter: { ensureIndexes: true } })).keys).toEqual([
      LAST,
      LIST,
    ]);
  });

  it('are left out when the sort could not use them', async () => {
    expect((await connect({ adapter: { url: false } })).keys).toEqual([]);
    expect((await connect({ adapter: { disableFallbackSort: true } })).keys).toEqual([]);
    expect((await connect({ adapter: { collation: { strength: 1 } } })).keys).toEqual([]);
  });

  it('log a failure instead of stopping startup', async () => {
    const createIndex = vi
      .fn()
      .mockRejectedValue(new Error('Index already exists with a different name'));

    const { warn } = await connect({ createIndex });

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0].msg).toContain('"tasks"');
  });
});
