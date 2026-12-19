import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { CollectionConfig } from 'frogbot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addFlagWithoutSqlDefault,
  columns,
  count,
  dropDealColumns,
  type Field,
  newConnections,
  oldConnections,
  query,
  schemaDump,
  sync,
  tables,
} from './shared.js';

const title: Field = { name: 'title', type: 'text' };
const company: Field = { name: 'company', type: 'text' };

const deals = (...fields: Field[]): CollectionConfig => ({ slug: 'deals', fields });
const notes: CollectionConfig = { slug: 'notes', fields: [{ name: 'body', type: 'text' }] };

describe('syncSchema on a SQLite file', () => {
  let dir: string;
  let n = 0;
  const dropDatabase = process.env.PAYLOAD_DROP_DATABASE;

  beforeAll(async () => {
    delete process.env.PAYLOAD_DROP_DATABASE;
    dir = await mkdtemp(join(tmpdir(), 'frogbot-schema-sync-'));
  });

  afterAll(async () => {
    if (dropDatabase !== undefined) process.env.PAYLOAD_DROP_DATABASE = dropDatabase;
    await rm(dir, { recursive: true, force: true });
  });

  async function seeded(): Promise<string> {
    const db = join(dir, `${++n}.db`);

    expect(await sync(db, [deals(title, company), notes])).toMatchObject({ ok: true });

    const conn = new DatabaseSync(db);

    for (let i = 0; i < 10; i++) {
      conn.prepare('INSERT INTO deals (title, company) VALUES (?, ?)').run(`Deal ${i}`, `Co ${i}`);
      conn.prepare('INSERT INTO notes (body) VALUES (?)').run(`Note ${i}`);
    }

    conn.close();

    return db;
  }

  it('creates every table on a new database, writes no migration row, and a second sync applies nothing', async () => {
    const db = join(dir, 'first.db');
    const first = await sync(db, [deals(title), notes]);

    expect(first).toMatchObject({ ok: true, kept: [] });
    expect(first.applied.some((s) => s.startsWith('CREATE TABLE `deals`'))).toBe(true);
    expect(count(db, 'SELECT count(*) FROM payload_migrations')).toBe(0);
    expect(await sync(db, [deals(title), notes])).toEqual({ ok: true, applied: [], kept: [] });
  });

  it('adds a new required field as a nullable column and keeps every row', async () => {
    const db = await seeded();
    const result = await sync(db, [
      deals(title, company, { name: 'dueDate', type: 'date', required: true }),
      notes,
    ]);

    expect(result).toMatchObject({ ok: true, kept: [] });
    expect(result.applied).toContain('ALTER TABLE `deals` ADD `due_date` text;');
    expect(columns(db, 'deals').find((c) => c.name === 'due_date')?.notnull).toBe(0);
    expect(count(db, 'SELECT count(*) FROM deals')).toBe(10);
  });

  it('keeps a removed field, with its values, and reports it', async () => {
    const db = await seeded();
    const result = await sync(db, [deals(title), notes]);

    expect(result).toEqual({
      ok: true,
      applied: [],
      kept: [
        'Schema sync kept 1 removed column with their data, hidden: deals.company. Nothing is deleted; a field or collection added back shows its data again.',
      ],
    });
    expect(count(db, 'SELECT count(company) FROM deals')).toBe(10);
  });

  it('keeps a removed collection, with its rows', async () => {
    const db = await seeded();
    const result = await sync(db, [deals(title, company)]);

    expect(result.applied.filter((s) => !/`(__new_)?_?notes(_v)?_rels`/.test(s))).toEqual([]);
    expect(result).toMatchObject({ ok: true });
    expect(result.kept).toEqual([
      'Schema sync kept 1 removed table with their data, hidden: notes. Nothing is deleted; a field or collection added back shows its data again.',
    ]);
    expect(count(db, 'SELECT count(*) FROM notes')).toBe(10);
    expect((await sync(db, [deals(title, company)])).applied).toEqual([]);
  });

  it('names every kept column and table in one line and keeps their data', async () => {
    const db = await seeded();
    const result = await sync(db, [deals()]);

    expect(result.kept).toEqual([
      'Schema sync kept 2 removed columns and 1 removed table with their data, hidden: deals.title, deals.company, notes. Nothing is deleted; a field or collection added back shows its data again.',
    ]);
    expect(result.kept.join()).not.toMatch(/back to show/);
    expect(count(db, 'SELECT count(title) + count(company) FROM deals')).toBe(20);
    expect(count(db, 'SELECT count(*) FROM notes')).toBe(10);
  });

  it('applies nothing and names the data when a change would delete it', async () => {
    const db = await seeded();
    const before = schemaDump(db);
    const result = await sync(db, [deals(title, company), notes], {
      afterSchemaInit: [dropDealColumns],
    });

    expect(result).toMatchObject({
      ok: false,
      applied: [],
      error: expect.stringMatching(
        /^The schema sync changed nothing: this version would delete .*deals\.company \(10 values\)/,
      ),
    });
    expect(schemaDump(db)).toEqual(before);
    expect(count(db, 'SELECT count(company) FROM deals')).toBe(10);
  });

  it('still refuses emptying a table for a required column whose default is only set in JavaScript', async () => {
    const db = await seeded();
    const result = await sync(db, [deals(title, company), notes], {
      afterSchemaInit: [addFlagWithoutSqlDefault],
    });

    expect(result).toMatchObject({
      ok: false,
      applied: [],
      error: expect.stringMatching(/would delete every row of deals \(10 rows\)/),
    });
    expect(count(db, 'SELECT count(*) FROM deals')).toBe(10);
  });

  it("refuses a type change that would hide text that isn't a number, applying nothing", async () => {
    const db = await seeded();
    const before = schemaDump(db);
    const result = await sync(db, [deals(title, { name: 'company', type: 'number' }), notes]);

    expect(result).toMatchObject({
      ok: false,
      applied: [],
      error:
        "The schema sync changed nothing: deals.company holds 10 text values that aren't numbers; change the field back, or clear those values, then save again.",
    });
    expect(schemaDump(db)).toEqual(before);
  });

  it.each([0, 1])(
    'rebuilds a pre-0.42 connections table with %i rows, copying only the columns it has',
    async (rows) => {
      const db = join(dir, `connections-${rows}.db`);

      expect(await sync(db, [oldConnections])).toMatchObject({ ok: true });

      const conn = new DatabaseSync(db);

      for (let i = 0; i < rows; i++) {
        conn.prepare('INSERT INTO conns (piece, status) VALUES (?, ?)').run('slack', 'b');
      }

      conn.close();

      const before = query(db, 'SELECT id, piece, status, created_at FROM conns ORDER BY id');
      const result = await sync(db, [newConnections]);

      expect(result).toMatchObject({ ok: true });
      expect(result.applied.some((s) => s.startsWith('INSERT INTO `__new_conns`'))).toBe(true);
      expect(columns(db, 'conns').map((c) => c.name)).toEqual(
        expect.arrayContaining(['app', 'holder', 'is_default']),
      );
      expect(query(db, 'SELECT id, piece, status, created_at FROM conns ORDER BY id')).toEqual(
        before,
      );
      expect(count(db, 'SELECT count(*) FROM conns WHERE is_default = 0')).toBe(rows);
      expect(await sync(db, [newConnections])).toMatchObject({ ok: true, applied: [] });
    },
  );

  it('leaves the version tables of a collection that turned versions off exactly as they are', async () => {
    const db = join(dir, 'versions-off.db');
    const fields: Field[] = [
      title,
      { name: 'url', type: 'text', required: true },
      { name: 'score', type: 'number' },
      { name: 'done', type: 'checkbox' },
      { name: 'due', type: 'date' },
      { name: 'meta', type: 'json' },
      { name: 'stage', type: 'select', options: ['lead', 'won'], defaultValue: 'lead' },
      { name: 'tags', type: 'text', hasMany: true },
      { name: 'kinds', type: 'select', hasMany: true, options: ['a', 'b'] },
      { name: 'note', type: 'relationship', relationTo: 'notes' },
      {
        name: 'patterns',
        type: 'array',
        fields: [{ name: 'label', type: 'text', required: true }],
      },
    ];

    const versioned: CollectionConfig = { slug: 'deals', fields, versions: true };

    expect(await sync(db, [versioned, notes])).toMatchObject({ ok: true });

    const conn = new DatabaseSync(db);

    conn.prepare('INSERT INTO _deals_v (version_title, version_url) VALUES (?, ?)').run('v1', 'u');
    conn.close();

    const before = schemaDump(db).filter(({ name }) => String(name).includes('_deals_v'));
    const result = await sync(db, [{ slug: 'deals', fields, versions: false }, notes]);

    expect(result).toMatchObject({ ok: true });
    expect(result.applied.filter((statement) => statement.includes('_deals_v'))).toEqual([]);
    expect(schemaDump(db).filter(({ name }) => String(name).includes('_deals_v'))).toEqual(before);
    expect(count(db, 'SELECT count(*) FROM _deals_v')).toBe(1);
  });

  it('builds and keeps the search tables of a search-enabled collection', async () => {
    const db = join(dir, 'search.db');
    const articles: CollectionConfig = {
      slug: 'articles',
      fields: [title],
      search: { titles: { lexical: { fields: ['title'] } } },
    };

    expect(await sync(db, [articles])).toMatchObject({ ok: true });

    const search = tables(db).filter((name) => name.startsWith('frogbot_search_'));

    expect(search.length).toBeGreaterThan(0);
    expect(
      await sync(db, [{ ...articles, fields: [title, { name: 'summary', type: 'text' }] }]),
    ).toMatchObject({
      ok: true,
      applied: [
        'ALTER TABLE `articles` ADD `summary` text;',
        'ALTER TABLE `_articles_v` ADD `version_summary` text;',
      ],
    });
    expect(tables(db)).toEqual(expect.arrayContaining(search));
    expect(count(db, 'SELECT count(*) FROM payload_migrations')).toBe(0);
  });

  it('builds the search tables of an index added to a collection whose table is unchanged', async () => {
    const db = join(dir, 'search-added.db');
    const articles: CollectionConfig = { slug: 'articles', fields: [title] };

    expect(await sync(db, [articles])).toMatchObject({ ok: true });

    const conn = new DatabaseSync(db);

    conn.prepare('INSERT INTO articles (title) VALUES (?)').run('Pelican pricing');
    conn.close();

    expect(
      await sync(db, [{ ...articles, search: { titles: { lexical: { fields: ['title'] } } } }]),
    ).toMatchObject({ ok: true });
    expect(tables(db).some((name) => name.startsWith('frogbot_search_'))).toBe(true);
    expect(count(db, 'SELECT count(*) FROM articles')).toBe(1);
  });

  it('drops the search tables of a removed index, and rebuilds them from the rows when it comes back', async () => {
    const db = join(dir, 'search-removed.db');
    const articles: CollectionConfig = { slug: 'articles', fields: [title] };
    const indexed = { ...articles, search: { titles: { lexical: { fields: ['title'] } } } };
    const searchTables = () => tables(db).filter((name) => name.startsWith('frogbot_search_'));

    expect(await sync(db, [indexed])).toMatchObject({ ok: true });

    const conn = new DatabaseSync(db);

    conn.prepare('INSERT INTO articles (title) VALUES (?)').run('Pelican pricing');
    conn.close();

    expect(await sync(db, [{ ...articles, fields: [title, company] }])).toMatchObject({ ok: true });
    expect(searchTables()).toEqual([]);
    expect(columns(db, 'articles').map((c) => c.name)).toContain('company');
    expect(count(db, 'SELECT count(*) FROM articles')).toBe(1);

    expect(await sync(db, [indexed])).toMatchObject({ ok: true });
    expect(searchTables().length).toBeGreaterThan(0);
    expect(
      count(
        db,
        "SELECT count(*) FROM frogbot_search_articles_titles_fts WHERE frogbot_search_articles_titles_fts MATCH 'pelican'",
      ),
    ).toBe(1);
  });

  describe('a rebuilt table keeps its unchanged UNIQUE index in the pass that rebuilds it', () => {
    const items = (...fields: Field[]): CollectionConfig => ({ slug: 'items', fields });
    const code: Field = { name: 'code', type: 'text', unique: true };
    const stamp: Field = { name: 'stamp', type: 'text', index: true };
    const flag: Field = { name: 'flag', type: 'checkbox', required: true, defaultValue: false };

    type Kit = { pushSchema: (...args: unknown[]) => Promise<{ statementsToExecute: string[] }> };

    const watch = (passes: string[][], stopAt?: number) => ({
      afterSchemaInit: [
        ({ adapter, schema }: { adapter: unknown; schema: unknown }) => {
          const db = adapter as { requireDrizzleKit: () => Promise<Kit> };
          const original = db.requireDrizzleKit.bind(db);

          db.requireDrizzleKit = async () => {
            const kit = await original();

            return {
              ...kit,
              pushSchema: async (...args: unknown[]) => {
                if (passes.length === stopAt) throw new Error('stopped between passes');

                const push = await kit.pushSchema(...args);

                passes.push(push.statementsToExecute);

                return push;
              },
            };
          };

          return schema;
        },
      ],
    });

    async function seededItems(): Promise<string> {
      const db = join(dir, `items-${++n}.db`);

      expect(await sync(db, [items(code, { ...stamp, required: true } as Field)])).toMatchObject({
        ok: true,
      });

      const conn = new DatabaseSync(db);

      conn.prepare('INSERT INTO items (code, stamp) VALUES (?, ?)').run('a', 'x');
      conn.prepare('INSERT INTO items (code, stamp) VALUES (?, ?)').run('b', 'y');
      conn.close();

      expect(
        query(db, "SELECT name FROM sqlite_master WHERE name = 'items_code_idx'"),
      ).toHaveLength(1);

      return db;
    }

    it('creates the UNIQUE index again in the same pass as the DROP TABLE', async () => {
      const db = await seededItems();
      const passes: string[][] = [];

      expect(await sync(db, [items(code, stamp, flag)], watch(passes) as never)).toMatchObject({
        ok: true,
      });

      const first = passes[0];
      const dropped = first.findIndex((s) => /^DROP TABLE `items`/.test(s));

      expect(dropped).toBeGreaterThan(-1);
      expect(first.slice(dropped)).toContain(
        'CREATE UNIQUE INDEX `items_code_idx` ON `items` (`code`);',
      );
      expect(first.filter((s) => s.includes('`items_code_idx`'))).toHaveLength(1);
    });

    it('leaves no window where the table accepts a duplicate code when the sync stops after its first pass', async () => {
      const db = await seededItems();

      await expect(sync(db, [items(code, stamp, flag)], watch([], 1) as never)).rejects.toThrow(
        'stopped between passes',
      );

      expect(count(db, 'SELECT count(*) FROM items')).toBe(2);

      const conn = new DatabaseSync(db);
      const insertDuplicate = () =>
        conn.prepare('INSERT INTO items (code, stamp) VALUES (?, ?)').run('a', 'dup');

      expect(insertDuplicate).toThrow(/UNIQUE constraint failed/);

      conn.close();
    });
  });
});
