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
