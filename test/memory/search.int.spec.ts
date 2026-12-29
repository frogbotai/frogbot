import type { FrogBot } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { StubEmbeddingModel } from '../__helpers/shared/StubEmbeddingModel.js';
import { startStubEmbeddingModel } from '../__helpers/shared/StubEmbeddingModel.js';
import { createMemoryHarness, database } from './runtime.js';
import { dimensions, embeddingModel, modelPort } from './shared.js';

type User = Awaited<ReturnType<ReturnType<typeof createMemoryHarness>['createUser']>>;

const email = 'The client prefers email';
const billing = 'Invoices go out on Fridays';
const paraphrase = 'How should I contact them?';
const unrelated = 'Write a haiku about autumn leaves';

describe(`memory search without AI (${database})`, () => {
  const harness = createMemoryHarness({
    memory: () => databaseMemory({ scopes: { client: ({ chat }) => chat?.client as string } }),
  });

  let frogbot: FrogBot;

  beforeAll(async () => {
    frogbot = await harness.boot();

    for (const text of [email, billing, 'Standups are at ten']) {
      await frogbot.memory.save({ scope: 'team', text });
    }

    await frogbot.memory.save({ scope: 'team', key: 'tone', text: 'Write formally' });
  });

  afterAll(() => harness.close());

  it('finds a memory by a word in it, ranked first', async () => {
    const hits = await frogbot.memory.search({ scope: 'team', query: 'Email please' });

    expect(hits[0]?.memory.text).toBe(email);
    expect(hits.map(({ memory }) => memory.text)).not.toContain('Standups are at ten');
  });

  it('finds a memory by its key', async () => {
    const hits = await frogbot.memory.search({ scope: 'team', query: 'tone' });

    expect(hits.map(({ memory }) => memory.key)).toContain('tone');
  });

  it('stays inside the scope', async () => {
    const owner = await harness.createUser('search-owner@frogbot.test');

    await frogbot.memory.save({ scope: 'me', user: owner, text: 'Email is my favorite' });

    const team = await frogbot.memory.search({ scope: 'team', query: 'favorite' });
    const mine = await frogbot.memory.search({ scope: 'me', user: owner, query: 'favorite' });

    expect(team).toEqual([]);
    expect(mine.map(({ memory }) => memory.text)).toEqual(['Email is my favorite']);
  });

  it('ranks the best match first in a large scope, however old it is', async () => {
    const big = { scope: 'client', chat: { client: 'big' } };

    await frogbot.memory.save({ ...big, text: 'Client email is ops@acme.test' });

    for (let index = 0; index < 600; index++) {
      await frogbot.memory.save({ ...big, key: `n${index}`, text: `Standup notes ${index}` });
    }

    const hits = await frogbot.memory.search({ ...big, query: "What's the client's email?" });

    expect(hits[0]?.memory.text).toBe('Client email is ops@acme.test');
  }, 120_000);

  it('returns nothing for a query with no matching words', async () => {
    expect(await frogbot.memory.search({ scope: 'team', query: 'zebra' })).toEqual([]);
  });
});

describe.skipIf(database === 'mongodb')('memory search by meaning', () => {
  const harness = createMemoryHarness({
    memory: () =>
      databaseMemory({
        embeddingModel,
        dimensions,
        scopes: { client: ({ chat }) => chat?.client as string },
      }),
  });

  let frogbot: FrogBot;
  let model: StubEmbeddingModel;

  beforeAll(async () => {
    model = await startStubEmbeddingModel({
      dimensions,
      port: modelPort,
      vectors: {
        [email]: [1, 0, 0],
        [billing]: [0, 1, 0],
        [paraphrase]: [0.9, 0.1, 0],
        [unrelated]: [0, 0, 1],
        'Thanks!': [1, 0, 0],
        ok: [0.95, 0.05, 0],
      },
    });

    frogbot = await harness.boot();

    await frogbot.memory.save({ scope: 'team', text: billing });
    await frogbot.memory.save({ scope: 'team', text: email });
  });

  afterAll(async () => {
    await harness.close();
    await model?.close();
  });

  it('finds a memory from a paraphrase that shares no words with it', async () => {
    const hits = await frogbot.memory.search({ scope: 'team', query: paraphrase });

    expect(hits[0]?.memory.text).toBe(email);
    expect(model.requests.at(-1)?.input).toEqual([paraphrase]);
  });

  it('embeds a query once when it is searched in several scopes', async () => {
    const user = await harness.createUser('embed-once@frogbot.test');
    const query = 'Who sends the invoices?';
    const before = model.requests.length;

    await frogbot.memory.search({ scope: 'team', query });
    await frogbot.memory.search({ scope: 'me', user, query });

    expect(model.requests.slice(before).map(({ input }) => input)).toEqual([[query]]);
  });

  const recall = (query: string, user: User) =>
    Promise.allSettled([
      frogbot.memory.search({ scope: 'me', user, query }),
      frogbot.memory.search({ scope: 'team', query }),
      frogbot.memory.search({ scope: 'client', chat: { client: 'acme' }, query }),
    ]);

  const embedded = (before: number) => model.requests.slice(before).map(({ input }) => input[0]);

  it('embeds a query once when several scopes search it at the same time', async () => {
    const user = await harness.createUser('embed-parallel@frogbot.test');
    const query = 'Who approves the invoices?';
    const before = model.requests.length;
    const results = await recall(query, user);

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    expect(embedded(before)).toEqual([query]);
  });

  it('gives each of two messages searched at the same time its own embedding', async () => {
    const user = await harness.createUser('embed-pair@frogbot.test');
    const before = model.requests.length;

    const [contact, haiku] = await Promise.all([recall(paraphrase, user), recall(unrelated, user)]);

    expect(contact[1]).toMatchObject({ value: [{ memory: { text: email } }] });
    expect(haiku[1]).toMatchObject({ value: [] });
    expect(new Set(embedded(before))).toEqual(new Set([paraphrase, unrelated]));
  });

  it('embeds the message again after its shared embedding failed for every scope', async () => {
    const user = await harness.createUser('embed-outage@frogbot.test');
    const query = 'Who refunds the invoices?';
    const failure = { error: { status: 400, body: { error: { message: 'usage limit' } } } };

    model.respond(failure, failure, failure);

    const outage = await recall(query, user);

    expect(outage.map(({ status }) => status)).toEqual(['rejected', 'rejected', 'rejected']);

    const before = model.requests.length;
    const retry = await recall(query, user);

    expect(retry.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    expect(embedded(before)).toEqual([query]);
  });

  it('searches nothing, and embeds nothing, for a query made only of stopwords', async () => {
    const before = model.requests.length;

    expect(await frogbot.memory.search({ scope: 'team', query: 'Thanks!' })).toEqual([]);
    expect(await frogbot.memory.search({ scope: 'team', query: 'ok' })).toEqual([]);
    expect(model.requests.slice(before)).toEqual([]);
  });

  it("embeds again when another call's shared embedding fails", async () => {
    const user = await harness.createUser('embed-retry@frogbot.test');
    const query = 'Who pays the invoices?';

    model.respond({ error: { status: 400, body: { error: { message: 'usage limit' } } } });

    const [first, second] = await Promise.allSettled([
      frogbot.memory.search({ scope: 'team', query }),
      frogbot.memory.search({ scope: 'me', user, query }),
    ]);

    expect(first).toMatchObject({ status: 'rejected', reason: { code: 'memory.unavailable' } });
    expect(second.status).toBe('fulfilled');
  });

  it('drops a meaning-only match below the similarity floor', async () => {
    expect(await frogbot.memory.search({ scope: 'team', query: unrelated })).toEqual([]);
  });
});
