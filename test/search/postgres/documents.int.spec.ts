import { mkdir, mkdtemp, readdir, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { CollectionConfig } from 'frogbot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createSearchDatabase, describePostgres, driver, type SearchDatabase } from './fixture.js';

type Booted = Awaited<ReturnType<SearchDatabase['boot']>>;

type Run = (args: { db: unknown }) => Promise<void>;

type Migration = { name: string; down: Run; up: Run };

type FrogBot = Booted['frogbot'];

const title = { name: 'title', type: 'text' as const };
const body = { name: 'body', type: 'textarea' as const };
const note = { name: 'note', type: 'text' as const };

const posts = (
  fields: CollectionConfig['fields'],
  lexical?: { fields: string[]; language?: string },
): CollectionConfig => ({
  slug: 'posts',
  versions: { drafts: true },
  fields,
  ...(lexical ? { search: { content: { lexical } } } : {}),
});

const both = { fields: ['title', 'body'], language: 'english' };

const records = [
  { title: 'Frog', body: 'A frog chorus of frogs' },
  { title: 'Running frogs' },
  { body: 'the frog and the pond' },
  { title: 'Newt' },
];

async function seed(frogbot: FrogBot) {
  for (const data of records) {
    await frogbot.create({
      collection: 'posts',
      data: { ...data, _status: 'published' },
      overrideAccess: true,
    });
  }
}

async function find(frogbot: FrogBot, text: string, options: { draft?: boolean } = {}) {
  const { hits } = await frogbot.search({
    collection: 'posts',
    index: 'content',
    query: { text },
    overrideAccess: true,
    ...options,
  });

  return hits.map(({ doc, score }) => ({ id: doc.id, score }));
}

async function getDocuments({ client }: SearchDatabase, table = 'posts') {
  const { rows } = await client.query<{ definition: string; name: string }>(
    `select a.attname as name, pg_get_expr(d.adbin, d.adrelid) as definition
     from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = $1::regclass and a.attgenerated = 's'`,
    [table],
  );

  return rows;
}

async function getSearchIndexes({ client }: SearchDatabase, table = 'posts') {
  const { rows } = await client.query<{ indexdef: string }>(
    `select indexdef from pg_indexes where tablename = $1 and indexdef like '%USING gin%'`,
    [table],
  );

  return rows.map(({ indexdef }) => indexdef);
}

async function rankFresh({ client }: SearchDatabase, text: string) {
  const document = `to_tsvector('english'::regconfig, coalesce(title, '') || ' ' || coalesce(body, ''))`;

  const { rows } = await client.query<{ id: number; score: number }>(
    `select id, ts_rank_cd(${document}, websearch_to_tsquery('english', $1)) as score from posts
     where ${document} @@ websearch_to_tsquery('english', $1) order by score desc, id`,
    [text],
  );

  return rows;
}

describePostgres(`postgres stored search documents [${driver}]`, () => {
  describe('development push', () => {
    let database: SearchDatabase;
    let ids: unknown[];

    beforeAll(async () => {
      process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true';

      database = await createSearchDatabase();
      await seed((await database.boot({ collections: [posts([title, body])] })).frogbot);
      ids = (await database.client.query('select id from posts order by id')).rows;
    });

    afterAll(async () => {
      delete process.env.PAYLOAD_FORCE_DRIZZLE_PUSH;

      await database?.shutdown();
    });

    const boot = async (...args: Parameters<typeof posts>) =>
      (await database.boot({ collections: [posts(...args)] })).frogbot;

    it('fills documents for the rows a table already has, with the ranks a fresh parse gives', async () => {
      await database.client.query(
        `create index posts_content_search_idx on posts using gin (to_tsvector('english'::regconfig, coalesce(title, '') || ' ' || coalesce(body, '')))`,
      );

      const frogbot = await boot([title, body], both);

      expect(await getSearchIndexes(database)).toEqual([
        expect.stringMatching(/posts_content_search_idx .*\(frogbot_search_\w{12}\)$/),
      ]);

      for (const text of ['frog', 'run', '"frog chorus"', 'frog -pond', 'the']) {
        expect(await find(frogbot, text)).toEqual(await rankFresh(database, text));
      }

      expect(await find(frogbot, 'frog')).toHaveLength(3);
      expect(await find(frogbot, 'frog', { draft: true })).toHaveLength(3);
    });

    it('never returns a document from a read, a write or a version', async () => {
      const frogbot = await boot([title, body], both);
      const options = { collection: 'posts', overrideAccess: true } as const;
      const created = await frogbot.create({ ...options, data: { title: 'Leak' } });
      const updated = await frogbot.update({ ...options, id: created.id, data: { body: 'x' } });
      const found = await frogbot.find(options);
      const versions = await frogbot.findVersions(options);

      await frogbot.delete({ ...options, id: created.id });

      expect(JSON.stringify([created, updated, found, versions])).not.toMatch(
        /frogbot_?search|tsvector/i,
      );
    });

    it('keeps the same column when another field is added', async () => {
      const before = await getDocuments(database);

      await boot([title, body, note], both);

      expect(await getDocuments(database)).toEqual(before);
    });

    it('replaces the column when the language or the fields change', async () => {
      expect(await find(await boot([title, body, note], { fields: ['title'] }), 'frogs')).toEqual([
        expect.objectContaining({ id: 2 }),
      ]);

      expect(await getDocuments(database)).toEqual([
        { name: expect.any(String), definition: expect.stringContaining("'simple'") },
      ]);

      expect(await getSearchIndexes(database)).toHaveLength(1);
      expect(await getDocuments(database, '_posts_v')).toHaveLength(1);
    });

    it('drops the column with the search config and keeps the rows', async () => {
      await boot([title, body, note]);

      expect(await getDocuments(database)).toEqual([]);
      expect(await getSearchIndexes(database)).toEqual([]);
      expect((await database.client.query('select id from posts order by id')).rows).toEqual(ids);
    });
  });

  describe('transactions', () => {
    let database: SearchDatabase;

    beforeAll(async () => {
      database = await createSearchDatabase();
    });

    afterAll(async () => {
      await database?.shutdown();
    });

    it('finds a record saved in the same transaction, and forgets it after a rollback', async () => {
      const { frogbot, payload } = await database.boot({
        collections: [posts([title, body], both)],
      });

      const req = await frogbot.createRequest();

      req.transactionID = (await payload.db.beginTransaction()) ?? undefined;

      const options = {
        collection: 'posts',
        index: 'content',
        query: { text: 'heron' },
        overrideAccess: true,
      };

      await frogbot.create({
        collection: 'posts',
        data: { title: 'Heron', _status: 'published' },
        overrideAccess: true,
        req,
      });

      expect((await frogbot.search({ ...options, req })).hits).toHaveLength(1);

      await payload.db.rollbackTransaction(req.transactionID!);

      expect((await frogbot.search(options)).hits).toEqual([]);
    });
  });

  describe('migrations', () => {
    let database: SearchDatabase;
    let directory: string;

    beforeAll(async () => {
      database = await createSearchDatabase();
      directory = await mkdtemp(join(tmpdir(), 'frogbot-search-documents-'));

      for (const name of ['db-postgres', 'db-vercel-postgres']) {
        const link = join(directory, 'node_modules', '@frogbotai', name);

        await mkdir(dirname(link), { recursive: true });

        await symlink(
          fileURLToPath(new URL(`../../../packages/${name}`, import.meta.url)),
          link,
          'dir',
        );
      }
    });

    afterAll(async () => {
      await database?.shutdown();
      await rm(directory, { recursive: true, force: true });
    });

    it('adds, keeps, replaces and drops the column across generated migrations, and back down', async () => {
      const migrationDir = join(directory, 'migrations');
      const migrations: Migration[] = [];

      const migrate = async (name: string, ...args: Parameters<typeof posts>) => {
        const { frogbot, payload } = await database.boot({
          collections: [posts(...args)],
          migrationDir,
          push: false,
        });

        const migrationName = `${migrations.length}_${name}`;

        await payload.db.createMigration({
          forceAcceptWarning: true,
          migrationName,
          payload,
        });

        const file = (await readdir(migrationDir)).find((entry) =>
          entry.endsWith(`_${migrationName}.ts`),
        )!;

        const { down, up } = await import(pathToFileURL(join(migrationDir, file)).href);

        migrations.push({ name: file.replace(/\.ts$/, ''), down, up });

        await payload.db.migrate({ migrations });

        return { frogbot, payload, sql: await readFile(join(migrationDir, file), 'utf8') };
      };

      const { frogbot } = await migrate('first', [title, body]);

      await seed(frogbot);

      const added = await migrate('added', [title, body], both);

      expect(await find(added.frogbot, 'frog')).toEqual(await rankFresh(database, 'frog'));

      const unrelated = await migrate('unrelated', [title, body, note], both);

      expect(unrelated.sql).not.toContain('frogbot_search_');

      const removed = await migrate('removed', [title, note], { fields: ['title', 'note'] });

      expect(await find(removed.frogbot, 'newt')).toHaveLength(1);
      expect(await getDocuments(database)).toHaveLength(1);

      const dropped = await migrate('dropped', [title, note]);

      expect(await getDocuments(database)).toEqual([]);

      const { db } = dropped.payload as unknown as { db: { drizzle: unknown } };

      for (const { down } of migrations.slice(-3).reverse()) await down({ db: db.drizzle });

      expect((await getDocuments(database))[0].definition).toContain("'english'");
      expect(await getSearchIndexes(database)).toHaveLength(1);
      expect((await database.client.query('select id from posts')).rows).toHaveLength(4);
    });
  });
});
