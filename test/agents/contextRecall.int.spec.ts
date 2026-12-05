import type { FrogBotInstance } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryHarness } from '../memory/runtime.js';

type Body = Record<string, unknown>;

type Scripted = { content: unknown[]; stop: string };

const model = 'anthropic/claude-haiku-4-5';

const done: Scripted = { content: [{ type: 'text', text: 'Done.' }], stop: 'end_turn' };

function toolCall(name: string, input: object): Scripted {
  return { content: [{ type: 'tool_use', id: `toolu_${name}`, name, input }], stop: 'tool_use' };
}

function systemText(request: Body): string {
  return ((request.system as { text: string }[] | undefined) ?? []).map((b) => b.text).join('\n');
}

function sentText(request: Body): string {
  return `${systemText(request)}\n${JSON.stringify(request.messages)}`;
}

function count(value: unknown, needle: string): number {
  return JSON.stringify(value).split(needle).length - 1;
}

let policies = 1;
let stamp = 0;

describe('recall and notices across a chat', () => {
  const originalFetch = globalThis.fetch;
  const requests: Body[] = [];
  const script: Scripted[] = [];

  const harness = createMemoryHarness({
    agents: [
      { slug: 'helper', model, instructions: 'Help the user.', memory: true },
      {
        slug: 'policies',
        model,
        instructions: () =>
          [
            'Help the user.',
            ...Array.from({ length: policies }, (_, index) => `Policy ${index + 1}.`),
          ].join('\n'),
        memory: true,
      },
      {
        slug: 'clock',
        model,
        instructions: () => `Help the user.\nNow: tick ${++stamp}.`,
        memory: true,
      },
    ] as never,
    memory: () => databaseMemory({ tools: { memory_forget: { approval: false } } }),
    providers: { anthropic: { apiKey: 'test-anthropic-key' } },
  });

  let frogbot: FrogBotInstance;
  let user: Awaited<ReturnType<typeof harness.createUser>>;
  let seq = 0;

  async function turn(agent: string, prompt: string, chatId?: number | string) {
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

      if (JSON.stringify(body.system).includes('Help the user.')) requests.push(body);

      const { content, stop } = script.shift() ?? done;

      return Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-4-5',
        content,
        stop_reason: stop,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      });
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
    user = await harness.createUser(`recall-${++seq}@frogbot.local`);
  });

  it('recalls a memory again once its text changed, after the stale copy', async () => {
    const saved = await frogbot.memory.save({ scope: 'me', user, text: 'Lives in Austin, Texas.' });
    const first = await turn('helper', 'Where do I live, Austin?');

    await frogbot.memory.update({
      scope: 'me',
      user,
      id: saved.id,
      text: 'Lives in Denver, Texas.',
    });

    const second = await turn('helper', 'Where do I live, Texas?', first.chatId);
    const messages = JSON.stringify(second.sent[0].messages);

    expect(JSON.stringify(first.sent[0].messages)).toContain('Lives in Austin');
    expect(messages).toContain('Lives in Denver');
    expect(messages.indexOf('Lives in Austin')).toBeLessThan(messages.indexOf('Lives in Denver'));
  });

  it('stops sending a memory forgotten in the chat', async () => {
    const saved = await frogbot.memory.save({ scope: 'me', user, text: 'Lives in Austin.' });
    const first = await turn('helper', 'Where do I live, Austin?');

    script.push(toolCall('memory_forget', { id: String(saved.id), scope: 'me' }), done);
    await turn('helper', 'Forget that I live in Austin.', first.chatId);

    const third = await turn('helper', 'Any brunch spots near me?', first.chatId);

    expect(JSON.stringify(first.sent[0].messages)).toContain('Lives in Austin.');
    expect(sentText(third.sent[0])).not.toContain('Lives in Austin.');
  });

  it('stops sending the old text of a memory updated in the chat', async () => {
    const saved = await frogbot.memory.save({ scope: 'me', user, text: 'Lives in Austin.' });
    const first = await turn('helper', 'Where do I live, Austin?');

    script.push(
      toolCall('memory_update', { id: String(saved.id), scope: 'me', text: 'Moved to Denver.' }),
      done,
    );

    await turn('helper', 'Actually I moved to Denver.', first.chatId);

    const third = await turn('helper', 'Any brunch spots near me?', first.chatId);

    expect(sentText(third.sent[0])).not.toContain('Lives in Austin.');
  });

  it('stops sending the old text of a memory replaced by memory_save with its key', async () => {
    await frogbot.memory.save({ scope: 'me', user, key: 'home', text: 'Lives in Austin.' });
    const first = await turn('helper', 'Where do I live, Austin?');

    script.push(
      toolCall('memory_save', { key: 'home', scope: 'me', text: 'Moved to Denver.' }),
      done,
    );

    await turn('helper', 'Actually I moved to Denver.', first.chatId);

    const third = await turn('helper', 'Any brunch spots near me?', first.chatId);

    expect(JSON.stringify(first.sent[0].messages)).toContain('Lives in Austin.');
    expect(sentText(third.sent[0])).not.toContain('Lives in Austin.');
  });

  it('sends newer text of a memory the agent updated in the chat', async () => {
    const saved = await frogbot.memory.save({ scope: 'me', user, text: 'Lives in Austin, Texas.' });
    const first = await turn('helper', 'Where do I live, Austin?');

    script.push(
      toolCall('memory_update', {
        id: String(saved.id),
        scope: 'me',
        text: 'Lives in Denver, Texas.',
      }),
      done,
    );

    await turn('helper', 'Actually I moved to Denver.', first.chatId);

    await frogbot.memory.update({
      scope: 'me',
      user,
      id: saved.id,
      text: 'Lives in Boulder, Texas.',
    });

    const third = await turn('helper', 'Where do I live in Texas?', first.chatId);
    const fourth = await turn('helper', 'Brunch near me in Texas?', first.chatId);

    expect(sentText(third.sent[0])).toContain('Lives in Boulder');
    expect(sentText(fourth.sent[0])).toContain('Lives in Boulder');
    expect(sentText(fourth.sent[0])).not.toContain('Lives in Austin');
  });

  it('sends only the added lines in each notice', async () => {
    policies = 1;

    const first = await turn('policies', 'Hello there, frog.');

    policies = 2;
    await turn('policies', 'Hello again, frog.', first.chatId);
    policies = 3;

    const third = await turn('policies', 'Still here, frog.', first.chatId);
    const messages = third.sent[0].messages;

    expect(systemText(third.sent[0])).not.toContain('Policy 2.');
    expect(count(messages, 'Policy 2.')).toBe(1);
    expect(count(messages, 'Policy 3.')).toBe(1);
    expect(count(messages, 'Policy 1.')).toBe(0);
    expect(count(messages, '<instructions-updated token=')).toBe(2);
  });

  it('warns once when instructions that change a line every run rebuild the chat prompt', async () => {
    const warn = vi.spyOn(frogbot.logger, 'warn');

    const first = await turn('clock', 'Hello there, frog.');

    await turn('clock', 'Hello again, frog.', first.chatId);
    await turn('clock', 'Still here, frog.', first.chatId);

    const warnings = warn.mock.calls.filter((call) =>
      call.some((arg) => typeof arg === 'string' && arg.includes('rebuilt and missed the cache')),
    );

    warn.mockRestore();

    expect(warnings).toHaveLength(1);
    expect(String(warnings[0].at(-1))).toContain("'clock'");
  });
});
