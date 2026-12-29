import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { SQLiteAdapter } from '@frogbotai/db-sqlite';
import { sql } from '@frogbotai/db-sqlite';
import type { CollectionConfig } from 'frogbot';
import { FrogBot, getFrogBotPayload } from 'frogbot/test';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildSearchObjects } from '../../../packages/frogbot/src/search/drizzle/sqlite/schema/buildSearchObjects.js';
import { getSearchTarget } from '../../../packages/frogbot/src/search/drizzle/sqlite/schema/getSearchTarget.js';
import { buildSearchConfig, sqliteAdapterOf } from './shared.js';

const databasePath = fileURLToPath(new URL('./search-versions.db', import.meta.url));

const open = () => true;

const build = (slug: string, id: 'integer' | 'text', localized: boolean): CollectionConfig => ({
  slug,
  access: { create: open, delete: open, read: open, update: open },
  versions: { drafts: { autosave: true } },
  fields: [
    ...(id === 'text' ? [{ name: 'id', type: 'text' } as const] : []),
    { name: 'title', type: 'text', localized },
    { name: 'rating', type: 'number' },
    { name: 'embedding', type: 'vector', dimensions: 2, localized },
  ],
  search: { content: { lexical: { fields: ['title'] }, vector: { field: 'embedding' } } },
});

const collections = [
  build('plain-docs', 'integer', false),
  build('keyed-docs', 'text', false),
  build('local-docs', 'integer', true),
];

type Doc = { id: number | string };

describe('SQLite version search', () => {
  let frogbot: FrogBot;
  let payload: Payload;
  let db: SQLiteAdapter;

  beforeAll(async () => {
    frogbot = await new FrogBot().init({
      config: await buildSearchConfig({ collections, url: `file:${databasePath}` }),
    });

    payload = getFrogBotPayload(frogbot);
    db = sqliteAdapterOf(payload.db);
  });

  afterAll(async () => {
    await frogbot.destroy();
    await rm(databasePath, { force: true });
  });

  it('leaves current vector indexes alone on a repeated push', async () => {
    const kit = await db.requireDrizzleKit();

    expect(await kit.pushSchema(db.schema, db.drizzle as never)).toMatchObject({ rebuild: false });
  });

  it('searches with the triggers a database keeps until its next migration', async () => {
    const run = (statement: string) => db.drizzle.run(sql.raw(statement));
    const everySave: Record<string, string[]> = {};

    for (const { slug } of collections) {
      const localized = slug === 'local-docs';

      const index = {
        name: 'content',
        filterFields: {},
        lexical: { fields: [{ path: 'title', localized }] },
        vector: {
          path: 'embedding',
          localized,
          approximate: true,
          dimensions: 2,
          metric: 'cosine' as const,
        },
      };

      everySave[slug] = [false, true].flatMap((versions) =>
        buildSearchObjects(
          getSearchTarget({ adapter: db as never, collection: slug, index, versions }),
          {
            onEverySave: true,
          },
        )!
          .objects.filter(({ type }) => type === 'trigger')
          .flatMap(({ name, sql: text }) => [`DROP TRIGGER "${name}"`, text]),
      );

      for (const statement of everySave[slug]) await run(statement);

      const { id } = (await frogbot.create({
        collection: slug,
        data: {
          ...(slug === 'keyed-docs' ? { id: 'kept' } : {}),
          _status: 'published',
          embedding: [1, 0],
          title: 'kept',
        },
        overrideAccess: true,
      })) as Doc;

      for (const title of ['draft', 'final']) {
        await frogbot.update({
          collection: slug,
          data: { _status: 'draft', embedding: [0, 1], title },
          draft: true,
          id,
          overrideAccess: true,
        } as never);
      }

      const find = async (query: object, draft: boolean) =>
        (
          await frogbot.search({
            collection: slug,
            draft,
            index: 'content',
            overrideAccess: true,
            query,
          })
        ).hits.map(({ doc }) => doc.id);

      expect(await find({ text: 'kept' }, false)).toEqual([id]);
      expect(await find({ text: 'draft' }, true)).toEqual([]);
      expect(await find({ text: 'final' }, true)).toEqual([id]);
      expect(await find({ vector: [0, 1] }, true)).toEqual([id]);

      const text = everySave[slug].find((statement) => statement.includes('"title"'))!;
      const name = /TRIGGER "([^"]+)"/.exec(text)![1];

      await run(`DROP TRIGGER "${name}"`);
      await run(text.replaceAll('title', 'rating'));

      await expect(find({ text: 'kept' }, false)).rejects.toMatchObject({
        code: 'search.not-ready',
      });

      await frogbot.delete({ collection: slug, id, overrideAccess: true } as never);
    }

    const kit = await db.requireDrizzleKit();
    const push = await kit.pushSchema(db.schema, db.drizzle as never);

    expect(push).toMatchObject({ rebuild: true });

    await push.apply();

    expect(await kit.pushSchema(db.schema, db.drizzle as never)).toMatchObject({ rebuild: false });
  });

  describe.each(['plain-docs', 'keyed-docs', 'local-docs'])('%s', (slug) => {
    const table = `_${slug.replace('-', '_')}_v`;
    let id: number | string;

    const count = async (from: string) =>
      (await db.drizzle.all<{ total: number }>(sql.raw(`SELECT count(*) AS total FROM ${from}`)))[0]
        .total;

    const expectLatestIndexed = async (vectors: number, rows = vectors) => {
      const [source, rowID] =
        slug === 'local-docs'
          ? [
              `${table} JOIN ${table}_locales ON ${table}_locales._parent_id = ${table}.id`,
              `${table}_locales.id`,
            ]
          : [table, `${table}.id`];

      const ids = (statement: string) =>
        db.drizzle.all<{ id: number }>(sql.raw(`${statement} ORDER BY 1`));

      const latest = `SELECT ${rowID} AS id FROM ${source} WHERE latest = 1`;

      const indexed = {
        lexical: await ids(`SELECT rowid AS id FROM frogbot_search_${table}_content_fts`),
        vectors: await ids(`SELECT id FROM frogbot_search_${table}_content_vectors`),
      };

      expect(indexed).toEqual({
        lexical: await ids(latest),
        vectors: await ids(`${latest} AND version_embedding IS NOT NULL`),
      });
      expect(indexed.vectors).toHaveLength(vectors);
      expect(indexed.lexical.length).toBeGreaterThanOrEqual(rows);
    };

    const hits = async (query: { text?: string; vector?: number[] }, options: object = {}) =>
      (
        await frogbot.search({
          collection: slug,
          draft: true,
          index: 'content',
          overrideAccess: true,
          query,
          ...options,
        })
      ).hits.map(({ doc, score }) => [doc.id, Math.round(score * 100) / 100]);

    const save = (data: object, options: object = {}) =>
      frogbot.update({
        collection: slug,
        data,
        draft: true,
        id,
        overrideAccess: true,
        ...options,
      } as never);

    beforeAll(async () => {
      id = (
        (await frogbot.create({
          collection: slug,
          data: {
            ...(slug === 'keyed-docs' ? { id: 'one' } : {}),
            _status: 'published',
            embedding: [1, 0],
            title: 'first',
          },
          overrideAccess: true,
        })) as Doc
      ).id;
    });

    it('indexes one version through drafts, autosaves, publishing, unpublishing and restoring', async () => {
      const [{ id: first }] = (
        await payload.findVersions({ collection: slug as never, overrideAccess: true })
      ).docs;

      for (let rating = 0; rating < 5; rating++) {
        await save({ _status: 'draft', rating });
        await save({ _status: 'draft', rating: rating + 10 }, { autosave: true });
      }

      expect(await count(table)).toBeGreaterThan(5);

      await expectLatestIndexed(1);

      expect(await hits({ vector: [1, 0] })).toEqual([[id, 1]]);

      await save({ _status: 'draft', embedding: [0, 1], title: 'second' }, { autosave: true });

      await expectLatestIndexed(1);

      expect(await hits({ vector: [0, 1] })).toEqual([[id, 1]]);
      expect(await hits({ vector: [1, 0] }, { draft: false })).toEqual([[id, 1]]);
      expect(await hits({ text: 'first' })).toEqual([]);
      expect(await hits({ text: 'second' })).toHaveLength(1);

      await save({ _status: 'published' }, { draft: false });

      await expectLatestIndexed(1);

      expect(await hits({ vector: [0, 1] }, { draft: false })).toEqual([[id, 1]]);

      await save({ _status: 'draft' }, { draft: false });

      await expectLatestIndexed(1);

      expect(await hits({ vector: [0, 1] }, { draft: false })).toEqual([]);
      expect(await hits({ vector: [0, 1] })).toEqual([[id, 1]]);

      await payload.restoreVersion({
        collection: slug as never,
        id: first,
        overrideAccess: true,
      });

      await expectLatestIndexed(1);

      expect(await hits({ vector: [1, 0] })).toEqual([[id, 1]]);
      expect(await hits({ text: 'first' })).toHaveLength(1);
    });

    it('keeps the previous version indexed when a save rolls back', async () => {
      const transactionID = (await db.beginTransaction())!;
      const req = { transactionID };

      await save({ _status: 'draft', embedding: [0, 1], title: 'rolled' }, { req });

      expect(await hits({ vector: [0, 1] }, { req })).toEqual([[id, 1]]);

      await db.rollbackTransaction(transactionID);

      await expectLatestIndexed(1);

      expect(await hits({ vector: [1, 0] })).toEqual([[id, 1]]);
      expect(await hits({ text: 'rolled' })).toEqual([]);
    });

    it('drops a cleared vector and brings it back', async () => {
      await save({ _status: 'draft', embedding: null });

      await expectLatestIndexed(0, 1);

      await save({ _status: 'draft', embedding: [0, 1] });

      await expectLatestIndexed(1);

      expect(await hits({ vector: [0, 1] })).toEqual([[id, 1]]);
    });

    it.runIf(slug === 'local-docs')('indexes every locale of the latest version', async () => {
      await save({ _status: 'draft', embedding: [1, 1], title: 'primero' }, { locale: 'es' });
      await save({ _status: 'draft', rating: 99 }, { locale: 'en' });

      await expectLatestIndexed(2);
    });

    it('empties the index when the record is deleted', async () => {
      await frogbot.delete({ collection: slug, id, overrideAccess: true } as never);

      await expectLatestIndexed(0);
    });
  });
});
