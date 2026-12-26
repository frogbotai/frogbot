import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { Where } from 'payload';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { BULK_UPDATE_BATCH_SIZE } from '../../packages/frogbot/src/collections/bulkUpdate.js';
import type { UpdateManyArgs } from '../../packages/frogbot/src/collections/config/types.js';
import { buildConfig } from '../../packages/frogbot/src/config/build.js';
import { FrogBot } from '../../packages/frogbot/src/frogbot.js';
import type { FrogBotRequest } from '../../packages/frogbot/src/types/request.js';
import { getTestDatabaseAdapter } from '../__helpers/shared/db/getTestDatabaseAdapter.js';

const ROWS = BULK_UPDATE_BATCH_SIZE * 2 + 10;

type Row = { id: number | string; batch: string; index: number; note?: string; state?: string };

type During = {
  firstWrite?: (req: FrogBotRequest) => Promise<unknown>;
  failOn?: number;
  failReads?: boolean;
  keepDrafts?: boolean;
  replaceArgs?: { data?: { state: string }; where?: Where };
};

type Calls = {
  before: number;
  after: { docs: number; where: unknown; limit: unknown }[];
  beforeRead: number;
  afterRead: number;
  saves: Map<Row['id'], number>;
};

const during: During = {};
const calls: Calls = { before: 0, after: [], beforeRead: 0, afterRead: 0, saves: new Map() };

const resetCalls = () => {
  calls.before = 0;
  calls.after = [];
  calls.beforeRead = 0;
  calls.afterRead = 0;
  calls.saves.clear();
};

describe(`bulk update [${process.env.FROGBOT_DATABASE || 'sqlite'}]`, () => {
  let frogbot: FrogBot;
  let databaseDir: string;

  const seed = async (batch: string, rows = ROWS) => {
    const ids: Row['id'][] = [];

    for (let index = 0; index < rows; index++) {
      const row = await frogbot.create({
        collection: 'rows',
        data: { batch, index, state: 'open' },
        overrideAccess: true,
      });

      ids.push(row.id);
    }

    resetCalls();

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
      localization: { locales: ['en', 'es'], defaultLocale: 'en' },
      collections: [
        { slug: 'editors', auth: true, fields: [] },
        {
          slug: 'pages',
          trash: true,
          versions: { drafts: true },
          fields: [{ name: 'title', type: 'text', localized: true }],
          hooks: {
            beforeOperation: [
              ({ args, operation }) => {
                if (operation !== 'update' || !during.keepDrafts) return;
                const { _status, ...data } = args.data;

                return { ...args, data };
              },
            ],
          },
        },
        {
          slug: 'rows',
          fields: [
            { name: 'batch', type: 'text', index: true },
            { name: 'index', type: 'number' },
            { name: 'note', type: 'text' },
            { name: 'state', type: 'text' },
          ],
          access: {
            read: () => true,
            update: () => ({ index: { less_than: ROWS - 5 } }),
          },
          hooks: {
            beforeOperation: [
              ({ args, operation }) => {
                if (operation !== 'update' || ('id' in args && args.id)) return;
                calls.before++;

                return { ...args, ...during.replaceArgs };
              },
            ],
            beforeRead: [
              () => {
                calls.beforeRead++;
                if (during.failReads) throw new Error('audit sink rejected the read');
              },
            ],
            afterRead: [
              () => {
                calls.afterRead++;
              },
            ],
            afterChange: [
              async ({ doc, operation, req }) => {
                calls.saves.set(doc.id, (calls.saves.get(doc.id) ?? 0) + 1);
                const { firstWrite } = during;
                during.firstWrite = undefined;
                if (operation === 'update') await firstWrite?.(req);
              },
            ],
            afterOperation: [
              ({ args, operation, result }) => {
                if (operation !== 'update') return result;
                const { docs } = result as unknown as { docs: Row[] };

                calls.after.push({
                  docs: docs.length,
                  where: 'where' in args && args.where,
                  limit: 'limit' in args && args.limit,
                });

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
    during.failReads = undefined;
    during.keepDrafts = undefined;
    during.replaceArgs = undefined;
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

  it('runs operation hooks once, with the whole args and result', async () => {
    await seed('hooks');

    await closeBatch('hooks', { limit: ROWS - 1 });

    expect(calls.before).toBe(1);
    expect(calls.after).toEqual([
      { docs: ROWS - 1, where: { batch: { equals: 'hooks' } }, limit: ROWS - 1 },
    ]);
    expect(Math.max(...calls.saves.values())).toBe(1);
  });

  it('applies the where and data a beforeOperation hook returns to every batch', async () => {
    await seed('replaced');
    during.replaceArgs = { where: { batch: { equals: 'replaced' } }, data: { state: 'archived' } };

    const { docs } = await closeBatch('unmatched');

    expect(docs).toHaveLength(ROWS);
    expect(Math.max(...calls.saves.values())).toBe(1);
    expect((await rowsOf('replaced')).every(({ state }) => state === 'archived')).toBe(true);
  });

  it.each([5, ROWS])('runs read hooks only as Payload does, updating %i records', async (rows) => {
    await seed(`reads-${rows}`, rows);

    await closeBatch(`reads-${rows}`);

    expect(calls).toMatchObject({ beforeRead: 0, afterRead: rows });
  });

  it('bulk delete runs read hooks only as Payload does', async () => {
    await seed('deleted', 5);

    await frogbot.delete({
      collection: 'rows',
      where: { batch: { equals: 'deleted' } },
      overrideAccess: true,
    });

    expect(calls).toMatchObject({ beforeRead: 0, afterRead: 5 });
  });

  it('keeps its batches when a read hook throws', async () => {
    const ids = await seed('throwing');
    during.failReads = true;

    during.firstWrite = (req) =>
      frogbot.db.updateOne({
        collection: 'rows',
        id: ids[ROWS - 1],
        data: { note: 'saved meanwhile' },
        req,
      });

    await closeBatch('throwing');
    during.failReads = false;

    expect((await rowsOf('throwing')).at(-1)).toMatchObject({ note: 'saved meanwhile' });
  });

  it('fails with the error of a failing lookup', async () => {
    await seed('lookup');
    const find = vi.spyOn(frogbot.db, 'find').mockRejectedValueOnce(new Error('database is busy'));

    await expect(closeBatch('lookup')).rejects.toThrow('database is busy');

    find.mockRestore();

    expect((await rowsOf('lookup')).every(({ state }) => state === 'open')).toBe(true);
  });

  it('refuses a where that cannot be queried', async () => {
    await expect(closeBatch('any', { where: { missing: { equals: 1 } } })).rejects.toThrow(
      'cannot be queried: missing',
    );
  });

  it('updates only what access allows, up to the limit', async () => {
    await seed('access');

    const { docs } = await closeBatch('access', {
      limit: BULK_UPDATE_BATCH_SIZE + 3,
      sort: '-index',
      overrideAccess: false,
    });

    expect((docs as unknown as Row[]).map(({ index }) => index)).toEqual(
      Array.from({ length: BULK_UPDATE_BATCH_SIZE + 3 }, (_, offset) => ROWS - 6 - offset),
    );
  });

  it('picks what a limit covers once, even when a picked record stops matching', async () => {
    const ids = await seed('picked');
    const limit = BULK_UPDATE_BATCH_SIZE * 2;

    during.firstWrite = (req) =>
      frogbot.update({
        collection: 'rows',
        id: ids[limit - 1],
        data: { batch: 'elsewhere' },
        overrideAccess: true,
        req,
      });

    expect((await closeBatch('picked', { limit })).docs).toHaveLength(limit - 1);
    expect((await rowsOf('picked')).slice(limit - 1).every(({ state }) => state === 'open')).toBe(
      true,
    );
  });

  describe('with drafts and trash', () => {
    const everyPage = { collection: 'pages', where: { id: { exists: true } } } as const;

    const pagesWith = async (where: Where) =>
      (await frogbot.count({ collection: 'pages', where, overrideAccess: true })).totalDocs;

    const seedPages = async () => {
      await frogbot.delete({ ...everyPage, trash: true, overrideAccess: true });

      for (let index = 0; index < ROWS; index++) {
        await frogbot.create({
          collection: 'pages',
          data: { title: 'First', _status: 'draft' },
          draft: true,
          overrideAccess: true,
        });
      }
    };

    it('saves drafts, publishes, trashes and restores every match', async () => {
      await seedPages();
      const update = (args: Partial<UpdateManyArgs<string>>) =>
        frogbot.update({ ...everyPage, data: {}, overrideAccess: true, ...args });

      const drafted = await update({ data: { title: 'Second' }, draft: true });

      expect(drafted.docs).toHaveLength(ROWS);
      expect(await pagesWith({ title: { equals: 'Second' } })).toBe(0);

      const published = await update({
        where: { title: { equals: 'First' } },
        data: { title: 'Third', _status: 'published' },
      });

      expect(published.docs).toHaveLength(ROWS);
      expect(await pagesWith({ _status: { equals: 'published' } })).toBe(ROWS);

      const trashed = await update({ data: { deletedAt: new Date().toISOString() } });

      expect(trashed.docs).toHaveLength(ROWS);
      expect(await pagesWith({})).toBe(0);

      const restored = await update({ data: { deletedAt: null }, trash: true });

      expect(restored.docs).toHaveLength(ROWS);
      expect(await pagesWith({})).toBe(ROWS);
    });

    it('lets a beforeOperation hook stop publishing every locale', async () => {
      await seedPages();
      during.keepDrafts = true;

      await frogbot.update({
        ...everyPage,
        data: { title: 'Second' },
        publishAllLocales: true,
        overrideAccess: true,
      });

      expect(await pagesWith({ _status: { equals: 'published' } })).toBe(0);
    });
  });

  it('applies limit and sort across batches', async () => {
    await seed('limit');
    const limit = BULK_UPDATE_BATCH_SIZE + 3;

    const { docs } = await closeBatch('limit', { limit, sort: '-index' });

    expect(docs).toHaveLength(limit);
    expect((await rowsOf('limit')).map(({ state }) => state)).toEqual([
      ...Array.from({ length: ROWS - limit }, () => 'open'),
      ...Array.from({ length: limit }, () => 'closed'),
    ]);
  });

  it('rolls every batch back when a hook fails on the last one', async () => {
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
