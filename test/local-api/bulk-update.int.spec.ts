import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BULK_UPDATE_PAGE_SIZE } from '../../packages/frogbot/src/collections/bulkUpdate.js';
import type { UpdateManyArgs } from '../../packages/frogbot/src/collections/config/types.js';
import { buildConfig } from '../../packages/frogbot/src/config/build.js';
import { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import type { FrogBotRequest } from '../../packages/frogbot/src/types/request.js';
import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

const ROWS = BULK_UPDATE_PAGE_SIZE * 2 + 10;

type Row = { id: number | string; batch: string; index: number; note?: string; state?: string };

const during: { firstWrite?: (req: FrogBotRequest) => Promise<unknown>; failOn?: number } = {};
const pages: number[] = [];

describe(`bulk update [${process.env.FROGBOT_DATABASE || 'sqlite'}]`, () => {
  let frogbot: FrogBot;
  let databaseDir: string;

  const seed = async (batch: string) => {
    const ids: Row['id'][] = [];

    for (let index = 0; index < ROWS; index++) {
      const row = await frogbot.create({
        collection: 'rows',
        data: { batch, index, state: 'open' },
        overrideAccess: true,
      });

      ids.push(row.id);
    }

    return ids;
  };

  const rowsOf = async (batch: string) =>
    (
      await frogbot.find({
        collection: 'rows',
        where: { batch: { equals: batch } },
        sort: 'index',
        pagination: false,
        overrideAccess: true,
      })
    ).docs as unknown as Row[];

  const closeBatch = (batch: string, args: Partial<UpdateManyArgs<string>> = {}) =>
    frogbot.update({
      collection: 'rows',
      where: { batch: { equals: batch } },
      data: { state: 'closed' },
      sort: 'index',
      overrideAccess: true,
      ...args,
    });

  beforeAll(async () => {
    databaseDir = await mkdtemp(join(tmpdir(), 'frogbot-bulk-update-'));
    const config = await buildConfig({
      secret: 'bulk-update-secret',
      db: await getTestDatabaseAdapter({
        sqlite: sqliteAdapter({
          client: { url: `file:${join(databaseDir, 'bulk-update.db')}` },
          transactionOptions: {},
        }),
      }),
      admin: { user: 'editors', importMap: { autoGenerate: false } },
      typescript: { autoGenerate: false },
      collections: [
        { slug: 'editors', auth: true, fields: [] },
        {
          slug: 'rows',
          fields: [
            { name: 'batch', type: 'text', index: true },
            { name: 'index', type: 'number' },
            { name: 'note', type: 'text' },
            { name: 'state', type: 'text' },
          ],
          hooks: {
            afterChange: [
              async ({ operation, req }) => {
                const { firstWrite } = during;
                during.firstWrite = undefined;
                if (operation === 'update') await firstWrite?.(req);
              },
            ],
            afterOperation: [
              ({ operation, result }) => {
                if (operation !== 'update') return result;
                const { docs } = result as unknown as { docs: Row[] };
                pages.push(docs.length);

                if (docs.some(({ index }) => index === during.failOn)) {
                  throw new Error('audit sink rejected the update');
                }

                return result;
              },
            ],
          },
        },
      ],
    });

    frogbot = await new FrogBot().init({ config, disableOnInit: true });
  }, 120_000);

  beforeEach(() => {
    during.firstWrite = undefined;
    during.failOn = undefined;
    pages.length = 0;
  });

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(databaseDir, { recursive: true, force: true });
  });

  it('keeps a save made to a later record while the update runs', async () => {
    const ids = await seed('kept');

    during.firstWrite = (req) =>
      frogbot.update({
        collection: 'rows',
        id: ids[ROWS - 1],
        data: { note: 'saved meanwhile' },
        overrideAccess: true,
        req,
      });

    const { docs, errors } = await closeBatch('kept');

    expect(errors).toEqual([]);
    expect(docs).toHaveLength(ROWS);
    expect((await rowsOf('kept')).at(-1)).toMatchObject({
      note: 'saved meanwhile',
      state: 'closed',
    });
  });

  it('leaves a record alone once it stops matching', async () => {
    const ids = await seed('left');

    during.firstWrite = (req) =>
      frogbot.update({
        collection: 'rows',
        id: ids[ROWS - 1],
        data: { batch: 'moved' },
        overrideAccess: true,
        req,
      });

    expect((await closeBatch('left')).docs).toHaveLength(ROWS - 1);
    expect(await rowsOf('moved')).toMatchObject([{ state: 'open' }]);
  });

  it('runs operation hooks once per page, and once for a small update', async () => {
    await seed('hooks');

    await closeBatch('hooks');

    expect(pages).toEqual([BULK_UPDATE_PAGE_SIZE, BULK_UPDATE_PAGE_SIZE, 10]);

    pages.length = 0;

    await closeBatch('hooks', {
      where: { and: [{ batch: { equals: 'hooks' } }, { index: { less_than: 5 } }] },
    });

    expect(pages).toEqual([5]);
  });

  it('applies limit and sort across pages', async () => {
    await seed('limit');
    const limit = BULK_UPDATE_PAGE_SIZE + 3;

    const { docs } = await closeBatch('limit', { limit, sort: '-index' });

    expect(docs).toHaveLength(limit);
    expect((await rowsOf('limit')).map(({ state }) => state)).toEqual([
      ...Array.from({ length: ROWS - limit }, () => 'open'),
      ...Array.from({ length: limit }, () => 'closed'),
    ]);
  });

  it('rolls every page back when a hook fails on the last one', async () => {
    await seed('fail');
    during.failOn = ROWS - 1;

    await expect(closeBatch('fail')).rejects.toThrow('audit sink rejected the update');

    expect((await rowsOf('fail')).every(({ state }) => state === 'open')).toBe(true);
  });

  it('refuses an update without a where', async () => {
    await seed('everything');

    await expect(closeBatch('everything', { where: undefined })).rejects.toThrow(
      "Missing 'where' query",
    );

    expect((await rowsOf('everything')).every(({ state }) => state === 'open')).toBe(true);
  });
});
