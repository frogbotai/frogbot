import { describe, expect, it } from 'vitest';

import { getDocumentStatements } from '../../../../packages/frogbot/src/search/drizzle/postgres/documentMigration.js';

const docs = {
  column: 'frogbot_search_a',
  expression: `to_tsvector('simple'::regconfig, coalesce("title", ''))`,
  index: 'docs_content_search_idx',
  sources: ['title'],
  table: 'docs',
};

const add = [
  `ALTER TABLE "docs" ADD COLUMN "frogbot_search_a" tsvector GENERATED ALWAYS AS (${docs.expression}) STORED;`,
  'CREATE INDEX "docs_content_search_idx" ON "docs" USING gin ("frogbot_search_a");',
];

const drop = ['ALTER TABLE "docs" DROP COLUMN "frogbot_search_a";'];

const plan = (options: Partial<Parameters<typeof getDocumentStatements>[0]>) =>
  getDocumentStatements({
    next: [docs],
    previous: [docs],
    schemaName: undefined,
    statements: [],
    ...options,
  });

describe('getDocumentStatements', () => {
  it('adds a missing column and drops a stale one', () => {
    expect(plan({ previous: [] })).toEqual({ after: add, before: [] });
    expect(plan({ next: [] })).toEqual({ after: [], before: drop });
  });

  it('leaves a current column alone when other fields change', () => {
    const statements = [
      'ALTER TABLE "docs" ADD COLUMN "title_note" varchar;',
      'ALTER TABLE "docs" ALTER COLUMN "title" SET NOT NULL;',
      'ALTER TABLE "docs" DROP COLUMN "rating";',
      'ALTER TABLE "other" DROP COLUMN "title";',
    ];

    expect(plan({ statements })).toEqual({ after: [], before: [] });
  });

  it.each([
    'ALTER TABLE "docs" DROP COLUMN "title";',
    'ALTER TABLE "docs" ALTER COLUMN "title" SET DATA TYPE text;',
  ])('rebuilds a column around %s', (statement) => {
    expect(plan({ statements: [statement] })).toEqual({ after: add, before: drop });
  });

  it('rebuilds a column whose index is gone or renamed', () => {
    expect(plan({ previous: [{ ...docs, index: null }] })).toEqual({ after: add, before: drop });
    expect(plan({ previous: [{ ...docs, index: 'old' }] })).toEqual({ after: add, before: drop });
  });

  it('names the schema when the adapter has one', () => {
    expect(plan({ next: [], schemaName: 'app' }).before).toEqual([
      'ALTER TABLE "app"."docs" DROP COLUMN "frogbot_search_a";',
    ]);
  });
});
