import type { FrogBot } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StubChatModel } from '../__helpers/shared/StubChatModel.js';
import { startStubChatModel } from '../__helpers/shared/StubChatModel.js';
import type { StubEmbeddingModel } from '../__helpers/shared/StubEmbeddingModel.js';
import { startStubEmbeddingModel } from '../__helpers/shared/StubEmbeddingModel.js';
import { createMemoryHarness, database } from './runtime.js';
import { chatModel, chatPort, dimensions, embeddingModel, modelPort } from './shared.js';

const agents = [
  { slug: 'helper', model: chatModel, instructions: 'Help the user.', memory: true },
  { slug: 'asker', model: chatModel, instructions: 'Ask the helper.', asks: ['helper'] },
] as never;

const fact = 'Acme pays net 30.';
const recallFailed = '[frogbot] Memory recall failed; answering without recalled memories.';

describe.skipIf(database === 'mongodb')('agent memory while the embedding provider is down', () => {
  const harness = createMemoryHarness({
    agents,
    memory: () => databaseMemory({ embeddingModel, dimensions }),
  });

  let frogbot: FrogBot;
  let model: StubChatModel;
  let embedder: StubEmbeddingModel;
  let user: Awaited<ReturnType<typeof harness.createUser>>;
  let release: () => void;
  let hold: Promise<void>;
  let sequence = 0;

  async function start(
    prompt: string,
    { abortSignal, agent = 'helper' }: { abortSignal?: AbortSignal; agent?: string } = {},
  ) {
    const turn = await frogbot.agents[agent].streamMessage({
      req: await frogbot.createRequest({ user }),
      prompt,
      ...(abortSignal ? { abortSignal } : {}),
    } as never);

    if (!('persistence' in turn)) throw new Error('Expected the turn to start.');

    return turn;
  }

  async function chat(prompt: string, options?: Parameters<typeof start>[1]) {
    const turn = await start(prompt, options);

    await turn.consumeStream();
    await turn.persistence;

    return turn;
  }

  const failures = () =>
    vi.mocked(frogbot.logger.error).mock.calls.filter((call) => call[1] === recallFailed);

  const sent = (index = 0) => JSON.stringify(model.requests[index]?.messages);

  beforeAll(async () => {
    model = await startStubChatModel(chatPort);
    embedder = await startStubEmbeddingModel({ port: modelPort, dimensions });
    frogbot = await harness.boot();

    await frogbot.memory.save({ scope: 'agent', agent: 'helper', text: fact });
  });

  afterAll(async () => {
    await model?.close();
    await embedder?.close();
    await harness.close();
  });

  beforeEach(async () => {
    model.reset();
    embedder.reset();
    user = await harness.createUser(`outage-${++sequence}@frogbot.test`);
    vi.spyOn(frogbot.logger, 'error');

    hold = new Promise((resolve) => {
      release = resolve;
    });
  });

  afterEach(() => {
    release();
    vi.restoreAllMocks();
  });

  it('answers without recalled memories, and keeps pinned ones, when embedding fails', async () => {
    await frogbot.memory.save({ scope: 'me', user, text: 'Call me Sam.', pinned: true });

    const refused = { error: { status: 401, body: { error: { message: 'bad key' } } } };

    embedder.respond(refused, refused, refused);
    model.respond({ text: 'Net 30, I think.' }, { text: 'Net 30.' });

    const turn = await chat('When does Acme pay?');

    expect(sent()).toContain('Call me Sam.');
    expect(sent()).not.toContain(fact);
    expect(failures()).toHaveLength(1);
    expect(failures()[0]?.[0]).toMatchObject({
      err: { message: expect.stringContaining(embeddingModel) as string },
    });

    embedder.reset();

    await chat('Does Acme pay late?');

    expect(turn).toBeDefined();
    expect(sent(1)).toContain(fact);
    expect(failures()).toHaveLength(1);
  });

  it('recalls after one failed try that the retry fixes', async () => {
    const busy = { error: { status: 429, body: { error: { message: 'slow down' } } } };

    embedder.respond(busy, busy, busy);
    model.respond({ text: 'Net 30.' });

    await chat('How soon does Acme pay?');

    expect(sent()).toContain(fact);
    expect(failures()).toEqual([]);
  });

  it('answers a chat and a consult when embedding hangs', async () => {
    embedder.respond({ hold }, { hold }, { hold });

    model.respond(
      {
        toolCalls: [
          {
            id: 'call-ask',
            name: 'ask_agent',
            input: { agent: 'helper', message: 'When does Acme pay us?' },
          },
        ],
      },
      { text: 'Ask Acme.' },
      { text: 'The helper is not sure.' },
    );

    await chat('Ask the helper when Acme pays.', { agent: 'asker' });

    expect(model.requests).toHaveLength(3);
    expect(sent(1)).toContain('When does Acme pay us?');
    expect(sent(1)).not.toContain(fact);
    expect(failures()).toHaveLength(1);
  });

  it('stops at once while embedding hangs, and the chat takes the next message', async () => {
    embedder.respond({ hold }, { hold }, { hold });

    const controller = new AbortController();
    const turn = chat('When will Acme pay?', { abortSignal: controller.signal });

    await vi.waitFor(() => expect(embedder.requests.length).toBeGreaterThan(0));

    const stoppedAt = Date.now();

    controller.abort();
    await turn.catch(() => undefined);

    expect(Date.now() - stoppedAt).toBeLessThan(2_000);
    expect(failures()).toEqual([]);

    const { docs } = await frogbot.find({
      collection: 'frogbot-chat-turns' as never,
      where: { state: { equals: 'running' } },
      overrideAccess: true,
    });

    expect(docs).toEqual([]);
  });

  it('reports a memory_save that could not be stored', async () => {
    model.respond(
      {
        toolCalls: [{ id: 'call-save', name: 'memory_save', input: { text: 'Prefers tea.' } }],
      },
      { text: 'I could not save that.' },
    );

    const refused = { error: { status: 401, body: { error: { message: 'bad key' } } } };

    embedder.respond(refused, refused, refused, refused);

    await chat('Remember my tea order.');

    const { docs } = await frogbot.memory.list({ scope: 'me', user });

    expect(docs).toEqual([]);
    expect(sent(1)).toContain(`Embedding model '${embeddingModel}' failed.`);
    expect(sent(1)).not.toContain('Saved [');
  });
});
