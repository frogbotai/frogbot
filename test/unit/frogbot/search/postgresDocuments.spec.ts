import { postgresAdapter } from '@frogbotai/db-postgres';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { buildConfig, type CollectionConfig, type FrogBotConfig } from 'frogbot';
import { FrogBot, getFrogBotPayload } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Schema = Record<string, Record<symbol, Record<string, unknown>>>;

const guides: CollectionConfig = {
  slug: 'guides',
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'body', type: 'textarea' },
    { name: 'summary', type: 'text', localized: true },
  ],
  search: {
    content: { lexical: { fields: ['title', 'body'], language: 'english' } },
    summary: { lexical: { fields: ['summary'] } },
    mixed: { lexical: { fields: ['title', 'summary'] } },
  },
};

const localization: FrogBotConfig['localization'] = {
  defaultLocale: 'en',
  locales: ['en', 'es'],
};

describe('Postgres text search documents', () => {
  const statements: string[] = [];
  let migrated = false;
  let frogbot: FrogBot;
  let schema: Schema;

  beforeAll(async () => {
    const config = await buildConfig({
      secret: 'search-documents',
      db: postgresAdapter({ pool: {} }),
      collections: [guides],
      localization,
      typescript: { autoGenerate: false },
    });

    frogbot = await new FrogBot().init({ config, disableDBConnect: true, disableOnInit: true });
    const { db } = getFrogBotPayload(frogbot) as unknown as {
      db: { drizzle: unknown; schema: Schema };
    };

    schema = db.schema;

    db.drizzle = {
      execute: (query: SQL) => {
        const statement = new PgDialect().sqlToQuery(query).sql;

        if (statement.includes('pg_attribute')) {
          return Promise.resolve({ rows: migrated ? [{}] : [] });
        }

        statements.push(statement);

        return Promise.resolve({ rows: [] });
      },
    };
  });

  afterAll(async () => {
    await frogbot?.destroy();
  });

  async function countParses(index: string, options: { draft?: boolean; locale?: string } = {}) {
    await frogbot.search({
      collection: 'guides',
      index,
      query: { text: 'frog' },
      overrideAccess: true,
      ...options,
    });

    return statements.pop()?.match(/to_tsvector\(/g)?.length ?? 0;
  }

  it('parses while the database has no stored document yet, and stops once it has', async () => {
    expect(await countParses('content')).toBe(2);
    expect(await countParses('content')).toBe(2);

    migrated = true;

    expect(await countParses('content')).toBe(0);
  });

  it('ranks and matches on a stored document instead of parsing each match again', async () => {
    expect(await countParses('content')).toBe(0);
    expect(await countParses('content', { draft: true })).toBe(0);
    expect(await countParses('summary', { locale: 'es' })).toBe(0);
  });

  it('parses once to match and once to rank when the fields live in two tables', async () => {
    expect(await countParses('mixed', { locale: 'es' })).toBe(2);
  });

  it('returns the schema snapshot synchronously, as drizzle-kit does', async () => {
    const { db } = getFrogBotPayload(frogbot) as unknown as {
      db: { requireDrizzleKit: () => Promise<{ generateDrizzleJson: (s: Schema) => unknown }> };
    };

    const { generateDrizzleJson } = await db.requireDrizzleKit();

    expect(generateDrizzleJson(schema)).toMatchObject({
      version: expect.any(String),
      frogbot: { search: expect.any(Array) },
    });
  });

  it('keeps stored documents out of the tables that reads and generated types use', () => {
    const columns = Object.values(schema).flatMap((table) =>
      Object.keys(table[Symbol.for('drizzle:Columns')] ?? {}),
    );

    expect(columns).toContain('title');
    expect(columns.filter((name) => name.startsWith('frogbot_search_'))).toEqual([]);
  });
});
