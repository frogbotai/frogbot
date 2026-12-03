import type { FrogBotInstance } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createMemoryHarness } from '../memory/runtime.js';

type Body = Record<string, unknown>;

const model = 'anthropic/claude-haiku-4-5';

const summary = ['## Objective', '- Keep helping.', '', '## Important Context', '- (none)'].join(
  '\n',
);

type Scripted = { content: unknown[]; stop: string; input: number };

const text = (value = 'Done.', input = 10): Scripted => ({
  content: [{ type: 'text', text: value }],
  stop: 'end_turn',
  input,
});

function respond({ content, stop, input }: Scripted) {
  return Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-4-5',
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: input, output_tokens: 5 },
  });
}

function systemText(request: Body): string {
  return ((request.system as { text: string }[] | undefined) ?? []).map((b) => b.text).join('\n');
}

function count(value: unknown, needle: string): number {
  return JSON.stringify(value).split(needle).length - 1;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'cache_control')
        .map(([key, entry]) => [key, strip(entry)]),
    );
  }

  return value;
}

let version = 1;

describe('context pipeline changes mid-chat', () => {
  const originalFetch = globalThis.fetch;
  const requests: Body[] = [];
  const script: Scripted[] = [];

  const harness = createMemoryHarness({
    agents: [
      { slug: 'helper', model, instructions: 'Help the user.', memory: true },
      {
        slug: 'shifty',
        model,
        instructions: () => `Help the user. Rule version ${version}.`,
        memory: true,
      },
    ] as never,
    memory: databaseMemory,
    providers: { anthropic: { apiKey: 'test-anthropic-key' } },
  });

  let frogbot: FrogBotInstance;
  let user: Awaited<ReturnType<typeof harness.createUser>>;
  let seq = 0;

  async function turn(agent: 'helper' | 'shifty', prompt: string, chatId?: number | string) {
    const before = requests.length;

    await frogbot.agents[agent].generate({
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

    return { chatId: chatId ?? docs[0].id, sent: requests.slice(before) };
  }

  beforeAll(async () => {
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);

      if (!url.startsWith('https://api.anthropic.com/')) return originalFetch(input, init);

      const body = JSON.parse(String(init?.body)) as Body;

      if (JSON.stringify(body.messages).includes('<template>')) return respond(text(summary));

      if (JSON.stringify(body.system).includes('Help the user.')) requests.push(body);

      return respond(script.shift() ?? text());
    };

    frogbot = await harness.boot();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await harness.close();
  });

  beforeEach(async () => {
    requests.length = 0;
    script.length = 0;
    user = await harness.createUser(`changes-${++seq}@frogbot.local`);
  });

  it('mid-turn compaction folds a pending notice into the new baseline and the next turn keeps it', async () => {
    const first = await turn('helper', 'Tell me about frogs.');

    await frogbot.memory.save({ scope: 'me', user, text: 'Allergic to newts.', pinned: true });

    script.push(
      {
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'memory_search', input: { query: 'newts' } },
        ],
        stop: 'tool_use',
        input: 199_000,
      },
      text('Found.'),
    );

    const second = await turn('helper', 'Look newts up.', first.chatId);
    const third = await turn('helper', 'And salamanders?', first.chatId);
    const last = second.sent.at(-1)!;

    expect(second.sent.length).toBe(2);
    expect(systemText(second.sent[0])).not.toContain('Allergic to newts.');
    expect(systemText(last)).toContain('Allergic to newts.');
    expect(count(last.messages, '<instructions-updated>')).toBe(0);
    expect(strip(third.sent[0].system)).toEqual(strip(last.system));
    expect(count(third.sent[0].messages, '<instructions-updated>')).toBe(0);
  });

  function expectSamePrefix(previous: Body, next: Body) {
    const before = strip(previous.messages) as unknown[];
    const after = strip(next.messages) as unknown[];

    expect(strip(next.system)).toEqual(strip(previous.system));
    expect(after.slice(0, before.length)).toEqual(before);
  }

  it('sends a notice for a pinned memory saved, then another when it is forgotten, keeping the prefix', async () => {
    const first = await turn('helper', 'Hello there, frog.');
    const saved = await frogbot.memory.save({
      scope: 'me',
      user,
      text: 'Prefers phone calls.',
      pinned: true,
    });

    const second = await turn('helper', 'Please call me about the pond.', first.chatId);

    await frogbot.memory.forget({ scope: 'me', user, id: saved.id });

    const third = await turn('helper', 'What about the lilies today?', first.chatId);
    const fourth = await turn('helper', 'And the reeds today?', first.chatId);

    expectSamePrefix(second.sent[0], third.sent[0]);
    expectSamePrefix(third.sent[0], fourth.sent[0]);

    expect(count(third.sent[0].messages, '<instructions-updated>')).toBe(2);
    expect(count(fourth.sent[0].messages, '<instructions-updated>')).toBe(2);
  });

  it('sends one notice when the instructions function returns new text', async () => {
    version = 1;

    const first = await turn('shifty', 'Hello there, frog.');

    version = 2;

    const second = await turn('shifty', 'Hello again, frog.', first.chatId);
    const third = await turn('shifty', 'Still here, frog.', first.chatId);

    expect(systemText(second.sent[0])).toContain('Rule version 1.');
    expect(count(second.sent[0].messages, 'Rule version 2.')).toBe(1);
    expect(count(third.sent[0].messages, '<instructions-updated>')).toBe(1);

    expectSamePrefix(second.sent[0], third.sent[0]);
  });
});
