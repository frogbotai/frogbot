import type { FrogBotInstance } from 'frogbot';
import type { MemoryAdapter } from 'frogbot/memory';
import { databaseMemory } from 'frogbot/memory';
import { branchChat, compactChat } from 'frogbot/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createMemoryHarness } from '../memory/runtime.js';

type Body = Record<string, unknown>;

type Block = Record<string, unknown>;

const model = 'anthropic/claude-haiku-4-5';

const summary = ['## Objective', '- Keep helping.', '', '## Important Context', '- (none)'].join(
  '\n',
);

function reply(text = 'Done.') {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-4-5',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

function withoutMarkers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMarkers);

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'cache_control')
        .map(([key, entry]) => [key, withoutMarkers(entry)]),
    );
  }

  return value;
}

function occurrences(value: unknown, text: string): number {
  return JSON.stringify(value).split(text).length - 1;
}

function systemText(request: Body): string {
  return ((request.system as Block[] | undefined) ?? []).map(({ text }) => text).join('\n');
}

function expectSamePrefix(previous: Body, next: Body) {
  const before = withoutMarkers(previous.messages) as unknown[];
  const after = withoutMarkers(next.messages) as unknown[];

  expect(withoutMarkers(next.system)).toEqual(withoutMarkers(previous.system));
  expect(after.slice(0, before.length)).toEqual(before);
}

function useAnthropic() {
  const originalFetch = globalThis.fetch;
  const requests: Body[] = [];

  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);

    if (!url.startsWith('https://api.anthropic.com/')) return originalFetch(input, init);

    const body = JSON.parse(String(init?.body)) as Body;

    if (JSON.stringify(body.messages).includes('<template>')) {
      return Response.json(reply(summary));
    }

    if (JSON.stringify(body.system).includes('Help the user.')) requests.push(body);

    return Response.json(reply());
  };

  return {
    requests,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

describe('agent context pipeline', () => {
  const harness = createMemoryHarness({
    agents: [{ slug: 'helper', model, instructions: 'Help the user.', memory: true }] as never,
    memory: databaseMemory,
    providers: { anthropic: { apiKey: 'test-anthropic-key' } },
  });

  let frogbot: FrogBotInstance;
  let user: Awaited<ReturnType<typeof harness.createUser>>;
  let anthropic: ReturnType<typeof useAnthropic>;
  let sequence = 0;

  async function turn(prompt: string, chatId?: number | string) {
    const before = anthropic.requests.length;

    await frogbot.agents.helper.generate({
      req: await frogbot.createRequest({ user }),
      prompt,
      ...(chatId === undefined ? {} : { chatId }),
    });

    const { docs } = await frogbot.find({
      collection: 'chats',
      sort: '-createdAt',
      limit: 1,
      overrideAccess: true,
    });

    return { chatId: chatId ?? docs[0].id, request: anthropic.requests.at(before)! };
  }

  async function storedMessages(chatId: number | string, overrideAccess = true) {
    const { docs } = await frogbot.find({
      collection: 'messages',
      where: { chat: { equals: chatId } },
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      overrideAccess,
      ...(overrideAccess ? {} : { req: await frogbot.createRequest({ user }) }),
    });

    return docs as unknown as Record<string, unknown>[];
  }

  beforeAll(async () => {
    anthropic = useAnthropic();
    frogbot = await harness.boot();
  });

  afterAll(async () => {
    anthropic.restore();
    await harness.close();
  });

  beforeEach(async () => {
    anthropic.requests.length = 0;
    user = await harness.createUser(`context-${++sequence}@frogbot.local`);
  });

  it('sends two turns in a row with the same cached prefix, recalled memories included', async () => {
    await frogbot.memory.save({ scope: 'me', user, text: 'Acme invoices are net 30.' });

    const first = await turn('When are Acme invoices due?');
    const second = await turn('And who signs the Acme invoices?', first.chatId);

    expect(occurrences(first.request.messages, 'Acme invoices are net 30.')).toBe(1);

    expectSamePrefix(first.request, second.request);

    expect(occurrences(second.request.messages, 'Acme invoices are net 30.')).toBe(1);
  });

  it('keeps the system prompt frozen and sends a pinned memory saved mid-chat as one notice', async () => {
    const first = await turn('Hello there, frog.');

    await frogbot.memory.save({ scope: 'me', user, text: 'Prefers phone calls.', pinned: true });

    const second = await turn('Please call me about the pond.', first.chatId);
    const third = await turn('What about the lilies?', first.chatId);

    expect(systemText(first.request)).not.toContain('Prefers phone calls.');

    expectSamePrefix(first.request, second.request);

    expect(occurrences(second.request.messages, '<instructions-updated token=')).toBe(1);
    expect(occurrences(second.request.messages, 'Prefers phone calls.')).toBe(1);

    expectSamePrefix(second.request, third.request);

    expect(occurrences(third.request.messages, 'Prefers phone calls.')).toBe(1);
  });

  it('stores turn context and the baseline where clients cannot read them', async () => {
    await frogbot.memory.save({ scope: 'me', user, text: 'The pond is behind the barn.' });

    const { chatId } = await turn('Where is the pond?');
    const stored = await storedMessages(chatId);
    const visible = await storedMessages(chatId, false);
    const chat = await frogbot.findByID({
      collection: 'chats',
      id: chatId,
      depth: 0,
      overrideAccess: false,
      req: await frogbot.createRequest({ user }),
    });

    expect(stored.find(({ role }) => role === 'user')?.context).toBeTruthy();
    expect(visible.length).toBe(stored.length);
    expect(visible.some((message) => 'context' in message)).toBe(false);
    expect('instructions' in chat).toBe(false);
  });

  it('copies stored turn context and the baseline into a branch', async () => {
    await frogbot.memory.save({ scope: 'me', user, text: 'The heron visits on Tuesdays.' });

    const source = await turn('When does the heron visit?');
    const assistant = (await storedMessages(source.chatId)).find(
      ({ role }) => role === 'assistant',
    )!;

    const { chatId } = await branchChat({
      req: await frogbot.createRequest({ user }),
      chatId: source.chatId,
      messageId: String(assistant.id),
    });

    const branched = await turn('And on which days does it not?', chatId);

    expectSamePrefix(source.request, branched.request);

    expect(occurrences(branched.request.messages, 'The heron visits on Tuesdays.')).toBe(1);
  });

  it('folds changes into a new baseline at compaction', async () => {
    const first = await turn('Tell me about frogs.');

    await turn('And toads?', first.chatId);
    await frogbot.memory.save({ scope: 'me', user, text: 'Allergic to newts.', pinned: true });

    await compactChat({ req: await frogbot.createRequest({ user }), chatId: first.chatId });

    const after = await turn('And newts?', first.chatId);

    expect(systemText(after.request)).toContain('Allergic to newts.');
    expect(occurrences(after.request.messages, '<instructions-updated token=')).toBe(0);
  });
});

describe('memory adapter context hooks', () => {
  const calls = { context: 0, beforeCompaction: [] as unknown[][] };

  const memory = (): MemoryAdapter => ({
    ...databaseMemory(),
    context: () => {
      calls.context++;

      return 'Profile: likes <b>lily pads</b>.';
    },
    beforeCompaction: ({ messages }) => {
      calls.beforeCompaction.push([...messages]);

      throw new Error('extraction failed');
    },
  });

  const harness = createMemoryHarness({
    agents: [{ slug: 'helper', model, instructions: 'Help the user.', memory: true }] as never,
    memory,
    providers: { anthropic: { apiKey: 'test-anthropic-key' } },
  });

  let frogbot: FrogBotInstance;
  let anthropic: ReturnType<typeof useAnthropic>;

  beforeAll(async () => {
    anthropic = useAnthropic();
    frogbot = await harness.boot();
  });

  afterAll(async () => {
    anthropic.restore();
    await harness.close();
  });

  it('builds the memory section from context() once per baseline, and starts beforeCompaction', async () => {
    const user = await harness.createUser('hooks@frogbot.local');
    const req = await frogbot.createRequest({ user });

    await frogbot.agents.helper.generate({ req, prompt: 'Hello, frog.' });

    const { docs } = await frogbot.find({
      collection: 'chats',
      sort: '-createdAt',
      limit: 1,
      overrideAccess: true,
    });

    const chatId = docs[0].id;

    await frogbot.agents.helper.generate({ req, prompt: 'Hello again, frog.', chatId });

    expect(calls.context).toBe(1);
    expect(systemText(anthropic.requests[0])).toContain(
      'Profile: likes &lt;b&gt;lily pads&lt;/b&gt;.',
    );
    expect(systemText(anthropic.requests[0])).toContain('<saved-memories>');

    expectSamePrefix(anthropic.requests[0], anthropic.requests[1]);

    await compactChat({ req: await frogbot.createRequest({ user }), chatId });

    expect(calls.beforeCompaction).toHaveLength(1);
    expect(JSON.stringify(calls.beforeCompaction[0])).toContain('Hello, frog.');

    await frogbot.agents.helper.generate({ req, prompt: 'Still there, frog?', chatId });

    expect(calls.context).toBe(2);
  });
});

describe('a memory adapter whose context() returns nothing', () => {
  const harness = createMemoryHarness({
    agents: [{ slug: 'helper', model, instructions: 'Help the user.', memory: true }] as never,
    memory: (): MemoryAdapter => ({ ...databaseMemory(), context: () => undefined }),
    providers: { anthropic: { apiKey: 'test-anthropic-key' } },
  });

  let frogbot: FrogBotInstance;
  let anthropic: ReturnType<typeof useAnthropic>;

  beforeAll(async () => {
    anthropic = useAnthropic();
    frogbot = await harness.boot();
  });

  afterAll(async () => {
    anthropic.restore();
    await harness.close();
  });

  it('sends a pinned memory saved mid-chat as a notice', async () => {
    const user = await harness.createUser('undefined-context@frogbot.local');

    await frogbot.agents.helper.generate({
      req: await frogbot.createRequest({ user }),
      prompt: 'Hello, frog.',
    });

    const { docs } = await frogbot.find({
      collection: 'chats',
      sort: '-createdAt',
      limit: 1,
      overrideAccess: true,
    });

    await frogbot.memory.save({ scope: 'me', user, text: 'Prefers phone calls.', pinned: true });

    await frogbot.agents.helper.generate({
      req: await frogbot.createRequest({ user }),
      prompt: 'Please call me about the pond.',
      chatId: docs[0].id,
    });

    const second = anthropic.requests.at(-1)!;

    expect(systemText(second)).not.toContain('Prefers phone calls.');
    expect(occurrences(second.messages, '<instructions-updated token=')).toBe(1);
    expect(occurrences(second.messages, 'Prefers phone calls.')).toBe(1);
  });
});
