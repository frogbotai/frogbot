import Database from 'libsql';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildSearchObjects } from '../../../packages/frogbot/src/search/drizzle/sqlite/schema/buildSearchObjects.js';
import {
  getCreateStatements,
  getDropStatements,
} from '../../../packages/frogbot/src/search/drizzle/sqlite/schema/statements.js';
import type {
  SearchRowKey,
  SearchTarget,
} from '../../../packages/frogbot/src/search/drizzle/sqlite/types.js';

const fts = 'search_fts';
const vectors = 'search_vectors';

function buildTarget(key: SearchRowKey, latest: boolean): SearchTarget {
  const localized = key === 'locales';

  return {
    collection: 'docs',
    name: 'search',
    table: 'docs',
    ...(latest ? { latest: 'latest' } : {}),
    ...(key === 'keys' ? { keys: 'search_keys' } : {}),
    ...(localized
      ? { locales: { locale: '_locale', parent: '_parent_id', table: 'locales' } }
      : {}),
    lexical: {
      columns: [
        { localized, name: 'title' },
        { localized: false, name: 'summary' },
      ],
      key,
      table: fts,
      tokenize: 'unicode61',
    },
    vector: {
      dimensions: 2,
      index: { key, name: 'search_vectors_idx', table: vectors },
      localized,
      metric: 'cosine',
      name: 'embedding',
    },
  };
}

const everySaveTriggers: Record<SearchRowKey, string[]> = {
  table: [
    `CREATE TRIGGER "search_insert" AFTER INSERT ON "docs" BEGIN INSERT INTO "search_fts" (rowid, "title", "summary") SELECT new."id", new."title", new."summary"; INSERT INTO "search_vectors" ("id", "embedding") SELECT new."id", vector32(new."embedding") WHERE new."embedding" IS NOT NULL AND json_array_length(new."embedding") = 2; END`,
    `CREATE TRIGGER "search_update" AFTER UPDATE OF "title", "summary", "embedding" ON "docs" BEGIN DELETE FROM "search_fts" WHERE rowid = old."id"; INSERT INTO "search_fts" (rowid, "title", "summary") SELECT new."id", new."title", new."summary"; DELETE FROM "search_vectors" WHERE "id" = old."id"; INSERT INTO "search_vectors" ("id", "embedding") SELECT new."id", vector32(new."embedding") WHERE new."embedding" IS NOT NULL AND json_array_length(new."embedding") = 2; END`,
    `CREATE TRIGGER "search_delete" AFTER DELETE ON "docs" BEGIN DELETE FROM "search_fts" WHERE rowid = old."id"; DELETE FROM "search_vectors" WHERE "id" = old."id"; END`,
  ],
  keys: [
    `CREATE TRIGGER "search_insert" AFTER INSERT ON "docs" BEGIN INSERT INTO "search_keys" ("parent") VALUES (new."id"); INSERT INTO "search_fts" (rowid, "title", "summary") SELECT k."id", new."title", new."summary" FROM "search_keys" k WHERE k."parent" = new."id"; INSERT INTO "search_vectors" ("id", "embedding") SELECT k."id", vector32(new."embedding") FROM "search_keys" k WHERE k."parent" = new."id" AND new."embedding" IS NOT NULL AND json_array_length(new."embedding") = 2; END`,
    `CREATE TRIGGER "search_update" AFTER UPDATE OF "title", "summary", "embedding" ON "docs" BEGIN DELETE FROM "search_fts" WHERE rowid = (SELECT "id" FROM "search_keys" WHERE "parent" = old."id"); INSERT INTO "search_fts" (rowid, "title", "summary") SELECT k."id", new."title", new."summary" FROM "search_keys" k WHERE k."parent" = new."id"; DELETE FROM "search_vectors" WHERE "id" = (SELECT "id" FROM "search_keys" WHERE "parent" = old."id"); INSERT INTO "search_vectors" ("id", "embedding") SELECT k."id", vector32(new."embedding") FROM "search_keys" k WHERE k."parent" = new."id" AND new."embedding" IS NOT NULL AND json_array_length(new."embedding") = 2; END`,
    `CREATE TRIGGER "search_delete" AFTER DELETE ON "docs" BEGIN DELETE FROM "search_fts" WHERE rowid = (SELECT "id" FROM "search_keys" WHERE "parent" = old."id"); DELETE FROM "search_vectors" WHERE "id" = (SELECT "id" FROM "search_keys" WHERE "parent" = old."id"); DELETE FROM "search_keys" WHERE "parent" = old."id"; END`,
  ],
  locales: [
    `CREATE TRIGGER "search_update" AFTER UPDATE OF "summary" ON "docs" BEGIN DELETE FROM "search_fts" WHERE rowid IN (SELECT "id" FROM "locales" WHERE "_parent_id" = old."id"); INSERT INTO "search_fts" (rowid, "title", "summary") SELECT l."id", l."title", new."summary" FROM "locales" l WHERE l."_parent_id" = new."id"; END`,
    `CREATE TRIGGER "search_delete" AFTER DELETE ON "docs" BEGIN DELETE FROM "search_fts" WHERE rowid IN (SELECT "id" FROM "locales" WHERE "_parent_id" = old."id"); DELETE FROM "search_vectors" WHERE "id" IN (SELECT "id" FROM "locales" WHERE "_parent_id" = old."id"); END`,
    `CREATE TRIGGER "search_locales_insert" AFTER INSERT ON "locales" BEGIN INSERT INTO "search_fts" (rowid, "title", "summary") SELECT new."id", new."title", s."summary" FROM "docs" s WHERE s."id" = new."_parent_id"; INSERT INTO "search_vectors" ("id", "embedding") SELECT new."id", vector32(new."embedding") FROM "docs" s WHERE s."id" = new."_parent_id" AND new."embedding" IS NOT NULL AND json_array_length(new."embedding") = 2; END`,
    `CREATE TRIGGER "search_locales_update" AFTER UPDATE OF "title", "embedding" ON "locales" BEGIN DELETE FROM "search_fts" WHERE rowid = old."id"; INSERT INTO "search_fts" (rowid, "title", "summary") SELECT new."id", new."title", s."summary" FROM "docs" s WHERE s."id" = new."_parent_id"; DELETE FROM "search_vectors" WHERE "id" = old."id"; INSERT INTO "search_vectors" ("id", "embedding") SELECT new."id", vector32(new."embedding") FROM "docs" s WHERE s."id" = new."_parent_id" AND new."embedding" IS NOT NULL AND json_array_length(new."embedding") = 2; END`,
    `CREATE TRIGGER "search_locales_delete" AFTER DELETE ON "locales" BEGIN DELETE FROM "search_fts" WHERE rowid = old."id"; DELETE FROM "search_vectors" WHERE "id" = old."id"; END`,
  ],
};

describe.each(['table', 'keys', 'locales'] as const)('SQLite search triggers, %s rows', (key) => {
  const content = key === 'locales' ? 'locales' : 'docs';
  let db: Database.Database;

  const open = (latest: boolean) => {
    db = new Database(':memory:');

    const type = key === 'keys' ? 'text' : 'integer';

    db.exec(
      `CREATE TABLE docs (id ${type} PRIMARY KEY, title text, summary text, rating integer, embedding text, latest integer);
       CREATE TABLE locales (id integer PRIMARY KEY, _locale text, _parent_id integer, title text, rating integer, embedding text);`,
    );

    for (const statement of getCreateStatements(buildSearchObjects(buildTarget(key, latest))!)) {
      db.exec(statement);
    }
  };

  const save = (id: number, latest = 1) => {
    db.exec(
      `INSERT INTO docs (id, title, summary, rating, embedding, latest) VALUES ('${id}', 'title', 'summary', 0, '[1,0]', ${latest})`,
    );

    if (key === 'locales') {
      db.exec(
        `INSERT INTO locales (id, _locale, _parent_id, title, rating, embedding) VALUES (${id}, 'en', ${id}, 'title', 0, '[1,0]')`,
      );
    }
  };

  const count = (table: string) =>
    (db.prepare(`SELECT count(*) AS total FROM ${table}`).get() as { total: number }).total;

  const writes = (statement: string) => {
    const total = () =>
      (db.prepare('SELECT total_changes() AS total').get() as { total: number }).total;

    const before = total();

    db.exec(statement);

    return total() - before;
  };

  it.each([false, true])('recognizes the triggers of a database not yet migrated', (latest) => {
    const { objects } = buildSearchObjects(buildTarget(key, latest), { onEverySave: true })!;

    expect(objects.filter(({ type }) => type === 'trigger').map(({ sql }) => sql)).toEqual(
      everySaveTriggers[key],
    );
  });

  describe('records', () => {
    beforeEach(() => {
      open(false);
      save(1);
    });

    it('leaves the index alone when no searchable value changes', () => {
      expect(writes(`UPDATE ${content} SET title = title, embedding = embedding, rating = 5`)).toBe(
        1,
      );
    });

    it('leaves the vector index alone when only text changes', () => {
      db.exec(`CREATE TABLE log (id integer)`);

      db.exec(
        `CREATE TRIGGER watch AFTER DELETE ON ${vectors} BEGIN INSERT INTO log VALUES (old.id); END`,
      );

      db.exec(`UPDATE ${content} SET title = 'renamed', embedding = embedding`);

      expect(count(`${fts} WHERE ${fts} MATCH 'renamed'`)).toBe(1);
      expect(count('log')).toBe(0);
    });

    it('follows a vector from null to set, changed and back', () => {
      const stored = () =>
        db.prepare(`SELECT vector_extract(embedding) AS embedding FROM ${vectors}`).all();

      db.exec(`UPDATE ${content} SET embedding = NULL`);

      expect(stored()).toEqual([]);

      db.exec(`UPDATE ${content} SET embedding = '[0,1]'`);

      expect(stored()).toMatchObject([{ embedding: '[0,1]' }]);

      db.exec(`UPDATE ${content} SET embedding = '[1,1]'`);

      expect(stored()).toMatchObject([{ embedding: '[1,1]' }]);

      db.exec(`UPDATE ${content} SET embedding = '[1,1,1]'`);

      expect(stored()).toEqual([]);
    });
  });

  describe('versions', () => {
    beforeEach(() => open(true));

    it('indexes only the latest version', () => {
      for (let id = 1; id <= 20; id++) {
        save(id);
        db.exec(`UPDATE docs SET latest = 0 WHERE id != '${id}'`);
      }

      expect(count(vectors)).toBe(1);
      expect(count(fts)).toBe(1);

      db.exec(`UPDATE docs SET latest = (id = '7')`);

      expect(count(vectors)).toBe(1);
      expect(count(`${fts} WHERE ${fts} MATCH 'title'`)).toBe(1);

      db.exec(`DELETE FROM docs WHERE id = '7'`);

      expect(count(vectors)).toBe(0);
      expect(count(fts)).toBe(0);
    });

    it('populates an existing table with only the latest versions', () => {
      const group = buildSearchObjects(buildTarget(key, true))!;

      save(1, 0);
      save(2);

      for (const statement of getDropStatements(group.objects)) db.exec(statement);

      for (const statement of getCreateStatements(group)) db.exec(statement);

      expect(count(vectors)).toBe(1);
      expect(count(fts)).toBe(1);
    });
  });
});
