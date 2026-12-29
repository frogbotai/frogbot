import type { FrogBotRequest } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { type BootedSearch, createSearchDatabase, type SearchDatabase } from './fixture.js';
import { articlesSlug, usersSlug } from './shared.js';

describe('D1 lexical search', () => {
  let database: SearchDatabase;
  let booted: BootedSearch;

  const create = (data: Record<string, unknown>, options: Record<string, unknown> = {}) =>
    booted.frogbot.create({
      collection: articlesSlug,
      data: { _status: 'published', ...data },
      overrideAccess: true,
      ...options,
    } as never) as Promise<{ id: number }>;

  const searchIDs = async (text: string, options: Record<string, unknown> = {}) => {
    const result = await booted.frogbot.search({
      collection: articlesSlug,
      index: 'content',
      query: { text },
      overrideAccess: true,
      ...options,
    } as never);

    return result.hits.map(({ doc }) => doc.id);
  };

  beforeAll(async () => {
    database = await createSearchDatabase();
    booted = await database.boot();
  });

  afterAll(async () => {
    await database.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  it('ranks matching records with FTS5 bm25 and reports the ranking method', async () => {
    const strong = await create({
      title: 'Account recovery',
      body: 'Recover your account with account recovery codes.',
    });

    const weak = await create({
      title: 'Billing',
      body: 'Account billing and account recovery for invoices, receipts, refunds and payment methods.',
    });

    await create({ title: 'Unrelated', body: 'Nothing to see.' });

    const result = await booted.frogbot.search({
      collection: articlesSlug,
      index: 'content',
      query: { text: 'account recovery' },
      overrideAccess: true,
    });

    expect(result.mode).toBe('lexical');
    expect(result.ranking).toEqual({
      method: 'sqlite-fts5',
      higherIsBetter: true,
      approximate: false,
    });
    expect(result.hits.map(({ doc }) => doc.id)).toEqual([strong.id, weak.id]);
    expect(result.hits[0].score).toBeGreaterThan(result.hits[1].score);
  });

  it('treats query syntax as plain terms', async () => {
    const created = await create({ title: 'NEAR and AND', body: 'Operators in text.' });

    expect(await searchIDs('NEAR(AND "unterminated')).toEqual([]);
    expect(await searchIDs('near:and')).toEqual([created.id]);
    expect(await searchIDs("'; DROP TABLE search_articles; --")).toEqual([]);
    expect(await searchIDs('near')).toEqual([created.id]);
  });

  it('ranks fields inside a group', async () => {
    const created = await create({ title: 'Grouped', details: { summary: 'Nested harbor notes' } });

    const result = await booted.frogbot.search({
      collection: articlesSlug,
      index: 'details',
      query: { text: 'harbor' },
      overrideAccess: true,
    });

    expect(result.hits.map(({ doc }) => doc.id)).toEqual([created.id]);
  });

  it('ranks only records the caller can read and that match where', async () => {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'tenant-a@example.com', password: 'password', tenant: 'a' },
      overrideAccess: true,
    });

    const req: FrogBotRequest = await booted.frogbot.createRequest({
      user: { ...user, collection: usersSlug } as never,
    });

    const visible = await create({ title: 'Shared keyword', tenant: 'a', rating: 5 });
    const low = await create({ title: 'Shared keyword', tenant: 'a', rating: 1 });

    await create({ title: 'Shared keyword keyword', tenant: 'b', rating: 5 });

    const result = await booted.frogbot.search({
      collection: articlesSlug,
      index: 'content',
      query: { text: 'keyword' },
      limit: 2,
      req,
    });

    const filtered = await booted.frogbot.search({
      collection: articlesSlug,
      index: 'content',
      query: { text: 'keyword' },
      where: { rating: { greater_than: 3 } },
      req,
    });

    expect(result.hits.map(({ doc }) => doc.id).sort()).toEqual([visible.id, low.id].sort());
    expect(filtered.hits.map(({ doc }) => doc.id)).toEqual([visible.id]);
  });

  it('filters by more IDs than D1 binds in one statement', async () => {
    const created = await create({ title: 'Listed keyword' });

    await create({ title: 'Unlisted keyword' });

    const ids = [created.id, ...Array.from({ length: 150 }, (_, index) => 100_000 + index)];

    expect(await searchIDs('keyword', { where: { id: { in: ids } } })).toEqual([created.id]);
  });

  it('rejects vector input on a lexical index', async () => {
    await expect(
      booted.frogbot.search({
        collection: articlesSlug,
        index: 'content',
        query: { text: 'keyword', vector: Array.from({ length: 1536 }, () => 0.1) },
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({ code: 'search.invalid', status: 400 });
  });
});
