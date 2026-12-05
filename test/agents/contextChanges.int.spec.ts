import type { FrogBotInstance } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createChannelChatAccess } from '../../packages/frogbot/dist/chat/channelAccess.js';
import { createMemoryHarness } from '../memory/runtime.js';

type Body = Record<string, unknown>;

const model = 'anthropic/claude-haiku-4-5';

const summary = ['## Objective', '- Keep helping.', '', '## Important Context', '- (none)'].join(
  '\n',
);

type Scripted = { content: unknown[]; stop: string; input: number } | { overflow: true };

const text = (value = 'Done.', input = 10): Scripted => ({
  content: [{ type: 'text', text: value }],
  stop: 'end_turn',
  input,
});

function respond(scripted: Scripted) {
  if ('overflow' in scripted) {
    return Response.json(
      {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'prompt is too long: 210000 tokens > 200000 maximum',
        },
      },
      { status: 400 },
    );
  }

  const { content, stop, input } = scripted;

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

function stream(text: string) {
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-4-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 0 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 },
    },
    { type: 'message_stop' },
  ];

  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );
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
        instructions: () =>
          ['Help the user.', ...(version > 1 ? [`Rule version ${version}.`] : [])].join('\n'),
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

      if (body.stream) return stream('Done.');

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
    expect(count(last.messages, '<instructions-updated token=')).toBe(0);
    expect(strip(third.sent[0].system)).toEqual(strip(last.system));
    expect(count(third.sent[0].messages, '<instructions-updated token=')).toBe(0);
  });

  function expectSamePrefix(previous: Body, next: Body) {
    const before = strip(previous.messages) as unknown[];
    const after = strip(next.messages) as unknown[];

    expect(strip(next.system)).toEqual(strip(previous.system));
    expect(after.slice(0, before.length)).toEqual(before);
  }

  it('sends a notice for a pinned memory saved, and rebuilds the baseline when it is forgotten', async () => {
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

    expect(count(second.sent[0].messages, '<instructions-updated token=')).toBe(1);
    expect(`${systemText(third.sent[0])}${JSON.stringify(third.sent[0].messages)}`).not.toContain(
      'Prefers phone calls.',
    );
    expect(count(third.sent[0].messages, '<instructions-updated token=')).toBe(0);

    expectSamePrefix(third.sent[0], fourth.sent[0]);
  });

  it('sends a notice when the instructions add a line, and rebuilds when they drop one', async () => {
    version = 1;

    const first = await turn('shifty', 'Hello there, frog.');

    version = 2;

    const second = await turn('shifty', 'Hello again, frog.', first.chatId);
    const third = await turn('shifty', 'Still here, frog.', first.chatId);

    version = 3;

    const fourth = await turn('shifty', 'Anything new, frog?', first.chatId);

    expect(systemText(second.sent[0])).not.toContain('Rule version 2.');
    expect(count(second.sent[0].messages, 'Rule version 2.')).toBe(1);
    expect(count(third.sent[0].messages, '<instructions-updated token=')).toBe(1);

    expectSamePrefix(second.sent[0], third.sent[0]);

    expect(systemText(fourth.sent[0])).toContain('Rule version 3.');
    expect(JSON.stringify(fourth.sent[0].messages)).not.toContain('Rule version 2.');
  });

  it('folds a pending notice into the new baseline on the overflow retry', async () => {
    const first = await turn('helper', 'Tell me about frogs.');

    await frogbot.memory.save({ scope: 'me', user, text: 'Allergic to newts.', pinned: true });

    const second = await turn('helper', 'And toads, please?', first.chatId);

    expect(count(second.sent[0].messages, 'Allergic to newts.')).toBe(1);

    script.push({ overflow: true }, text('Retried.'));

    const third = await turn('helper', 'And newts, please?', first.chatId);
    const retried = third.sent.at(-1)!;
    const fourth = await turn('helper', 'And salamanders?', first.chatId);

    expect(third.sent.length).toBe(2);
    expect(systemText(retried)).toContain('Allergic to newts.');
    expect(count(retried.messages, '<instructions-updated token=')).toBe(0);
    expect(strip(fourth.sent[0].system)).toEqual(strip(retried.system));
    expect(count(fourth.sent[0].messages, '<instructions-updated token=')).toBe(0);
  });

  it("never sends one author's memories or notices in another author's turn of a channel thread", async () => {
    const alice = await harness.createUser(`alice-${seq}@frogbot.local`);
    const bob = await harness.createUser(`bob-${seq}@frogbot.local`);
    const channelKey = `thread-${seq}-${Date.now()}`;

    await frogbot.memory.save({
      scope: 'me',
      user: alice,
      text: 'Alice salary is 91k.',
      pinned: true,
    });

    await frogbot.memory.save({ scope: 'me', user: alice, text: 'Alice heron diagnosis: gout.' });

    const chat = await frogbot.create({
      collection: 'chats',
      data: {
        agent: 'helper',
        user: alice.id,
        channel: 'slack',
        channelKey,
        channelThread: { thread: { id: channelKey } },
      },
      overrideAccess: true,
    });

    async function post(as: typeof alice, prompt: string) {
      const req = await frogbot.createRequest({
        user: as,
        context: {
          channel: { piece: 'slack', threadId: channelKey, author: { id: String(as.id) } },
        },
      });

      const result = (await frogbot.agents.helper.streamMessage({
        req,
        chatId: chat.id,
        channelAccess: createChannelChatAccess({
          req,
          agentSlug: 'helper',
          chatId: chat.id,
          channelKey,
        }),
        prompt,
        clientTools: { kinds: [], approval: true },
      })) as { persistence: Promise<void> };

      await result.persistence;

      return requests.at(-1)!;
    }

    const first = await post(alice, 'What is the heron diagnosis?');

    await frogbot.memory.save({
      scope: 'me',
      user: alice,
      text: 'Alice prefers email.',
      pinned: true,
    });

    const second = await post(alice, 'Any news on the heron?');
    const third = await post(bob, 'Any news on the pond today?');
    const fourth = await post(alice, 'And the heron diagnosis again?');
    const sentToBob = `${systemText(third)}\n${JSON.stringify(third.messages)}`;

    expect(systemText(first)).toContain('Alice salary is 91k.');
    expect(JSON.stringify(first.messages)).toContain('gout');
    expect(count(second.messages, 'Alice prefers email.')).toBe(1);
    expect(sentToBob).not.toContain('Alice salary is 91k.');
    expect(sentToBob).not.toContain('Alice prefers email.');
    expect(sentToBob).not.toContain('gout');
    expect(`${systemText(fourth)}\n${JSON.stringify(fourth.messages)}`).toContain('gout');
    expect(count(fourth.messages, 'Alice prefers email.')).toBe(1);
    expect(strip(fourth.system)).toEqual(strip(second.system));

    const fifth = await post(bob, 'And the pond tomorrow?');
    const sixth = await post(alice, 'One more heron question?');

    expect(strip(fifth.system)).toEqual(strip(third.system));
    expect(strip(sixth.system)).toEqual(strip(fourth.system));
  });
});
