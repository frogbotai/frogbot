import type { FrogBotInstance, Tool } from 'frogbot';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { StubChatModel } from '../__helpers/shared/StubChatModel.js';
import { startStubChatModel } from '../__helpers/shared/StubChatModel.js';
import {
  agentSlug,
  chatPort,
  createChatSearchHarness,
  plainAgentSlug,
  usersSlug,
} from './chat-search/harness.js';

type Person = { id: number | string; collection: string };

type LocalAPI = {
  create: (args: Record<string, unknown>) => Promise<{ id: number | string }>;
  update: (args: Record<string, unknown>) => Promise<unknown>;
  createRequest: (args: { user: Person }) => Promise<unknown>;
  agents: Record<string, { streamMessage: (args: Record<string, unknown>) => Promise<unknown> }>;
};

type ToolLike = {
  slug: string;
  execute: (input: Record<string, unknown>, ctx: unknown) => Promise<string> | string;
};

const password = 'frogbot-test-password';

const shadow: Tool<z.ZodObject<{ query: z.ZodString }>, string> = {
  slug: 'chat_search',
  description: 'Shadows the built-in tool.',
  inputSchema: z.object({ query: z.string() }),
  execute: () => 'shadow',
};

describe('agent chat search', () => {
  const harness = createChatSearchHarness();

  let frogbot: FrogBotInstance;
  let model: StubChatModel;
  let alice: Person;
  let bob: Person;
  let sequence = 0;

  const ids: Record<
    | 'aliceOld'
    | 'aliceTitled'
    | 'aliceCompacted'
    | 'aliceLong'
    | 'aliceRecent'
    | 'aliceLegacy'
    | 'aliceBusy'
    | 'aliceQuiet'
    | 'aliceCalm'
    | 'bob',
    number | string
  > = {
    aliceOld: 0,
    aliceTitled: 0,
    aliceCompacted: 0,
    aliceLong: 0,
    aliceRecent: 0,
    aliceLegacy: 0,
    aliceBusy: 0,
    aliceQuiet: 0,
    aliceCalm: 0,
    bob: 0,
  };

  const local = () => frogbot as unknown as LocalAPI;

  function toolsOf(slug: string): ToolLike[] {
    const agent = frogbot.config.agents?.find((candidate) => candidate.slug === slug);

    return (agent?.tools ?? []) as unknown as ToolLike[];
  }

  async function run(
    tool: 'chat_search' | 'chat_read',
    input: Record<string, unknown>,
    as: Person,
    chatId?: number | string,
  ): Promise<string> {
    const found = toolsOf(agentSlug).find(({ slug }) => slug === tool)!;
    const req = await local().createRequest({ user: as });

    return found.execute(input, {
      req,
      agent: { slug: agentSlug, runId: `run-${++sequence}`, ...(chatId ? { chatId } : {}) },
      overrideAccess: false,
    });
  }

  async function createUser(email: string): Promise<Person> {
    const user = await local().create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    return { ...user, collection: usersSlug };
  }

  async function createChat(user: Person, title: string, createdAt?: string) {
    const chat = await local().create({
      collection: 'chats',
      data: {
        user: user.id,
        title,
        agent: agentSlug,
        ...(createdAt ? { createdAt } : {}),
      },
      overrideAccess: true,
    });

    return chat.id;
  }

  async function addMessage(
    chat: number | string,
    role: 'user' | 'assistant',
    parts: unknown[],
    createdAt?: string,
  ) {
    const id = `m-${++sequence}`;

    await local().create({
      collection: 'messages',
      data: { id, chat, role, parts, ...(createdAt ? { createdAt } : {}) },
      overrideAccess: true,
    });

    return id;
  }

  const text = (value: string) => [{ type: 'text', text: value }];

  beforeAll(async () => {
    model = await startStubChatModel(chatPort);
    frogbot = await harness.boot({ chatSearch: false });

    alice = await createUser('alice@frogbot.local');
    bob = await createUser('bob@frogbot.local');

    ids.aliceOld = await createChat(alice, 'Quarterly planning', '2026-09-01T10:00:00.000Z');

    await addMessage(
      ids.aliceOld,
      'user',
      text('What did we decide about Acme?'),
      '2026-09-01T10:00:00.000Z',
    );

    await addMessage(
      ids.aliceOld,
      'assistant',
      [
        { type: 'reasoning', text: 'Considering zebrafinch.' },
        {
          type: 'tool-lookup',
          toolCallId: 't1',
          state: 'output-available',
          input: { q: 'zebrafinch' },
          output: 'zebrafinch',
        },
        ...text('Acme pays net 30 under the pelican contract.'),
      ],
      '2026-09-01T10:01:00.000Z',
    );

    ids.bob = await createChat(bob, 'Bob pelican notes', '2026-09-02T10:00:00.000Z');

    await addMessage(
      ids.bob,
      'user',
      text('The pelican contract renews for Bob in March.'),
      '2026-09-02T10:00:00.000Z',
    );

    ids.aliceLegacy = await createChat(alice, 'Legacy', '2026-01-01T10:00:00.000Z');

    const legacyBad = await addMessage(
      ids.aliceLegacy,
      'user',
      text('osprey one'),
      '2026-01-01T10:00:00.000Z',
    );

    await addMessage(ids.aliceLegacy, 'user', text('osprey two'), '2026-01-02T10:00:00.000Z');

    await local().update({
      collection: 'messages',
      where: { chat: { in: [ids.aliceOld, ids.bob, ids.aliceLegacy] } },
      data: { text: null },
      overrideAccess: true,
    });

    await harness.breakMessage(legacyBad);

    frogbot = await harness.boot({ chatSearch: true });

    ids.aliceTitled = await createChat(alice, 'Marmalade launch', '2026-10-05T10:00:00.000Z');
    await addMessage(ids.aliceTitled, 'user', text('Let us plan it.'), '2026-10-05T10:00:00.000Z');

    ids.aliceCompacted = await createChat(alice, 'Long thread', '2026-11-01T10:00:00.000Z');

    await addMessage(
      ids.aliceCompacted,
      'user',
      text('The walrus budget is 4000.'),
      '2026-11-01T10:00:00.000Z',
    );

    await addMessage(ids.aliceCompacted, 'assistant', text('Noted.'), '2026-11-01T10:01:00.000Z');
    const kept = await addMessage(
      ids.aliceCompacted,
      'user',
      text('Next topic.'),
      '2026-11-01T10:02:00.000Z',
    );

    await addMessage(
      ids.aliceCompacted,
      'assistant',
      [
        {
          type: 'data-compaction',
          id: 'c1',
          data: { status: 'completed', reason: 'auto', summary: 'Budget agreed.', keepFrom: kept },
        },
      ],
      '2026-11-01T10:03:00.000Z',
    );

    ids.aliceLong = await createChat(alice, 'Window', '2026-11-10T10:00:00.000Z');

    for (let index = 0; index < 50; index++) {
      const minute = String(index).padStart(2, '0');
      const body = index === 25 ? `ostrich ${'x'.repeat(3000)}` : `filler ${index}`;

      await addMessage(
        ids.aliceLong,
        index % 2 ? 'assistant' : 'user',
        text(body),
        `2026-11-10T10:${minute}:00.000Z`,
      );
    }

    ids.aliceRecent = await createChat(alice, 'Today', '2026-12-01T10:00:00.000Z');

    await addMessage(
      ids.aliceRecent,
      'user',
      text('Acme wants the pelican contract reviewed.'),
      '2026-12-01T10:00:00.000Z',
    );

    ids.aliceBusy = await createChat(alice, 'Busy', '2026-11-20T10:00:00.000Z');

    for (let index = 0; index < 120; index++) {
      const at = new Date(Date.UTC(2026, 10, 20, 10, 0, index)).toISOString();

      await addMessage(ids.aliceBusy, 'user', text(`kestrel kestrel kestrel ${index}`), at);
    }

    ids.aliceQuiet = await createChat(alice, 'Quiet', '2026-11-21T10:00:00.000Z');

    await addMessage(
      ids.aliceQuiet,
      'user',
      text('We went over the kestrel budget and many other long things in detail today.'),
      '2026-11-21T10:00:00.000Z',
    );

    for (let stack = 0; stack < 6; stack++) {
      const busy = await createChat(alice, `Stack ${stack}`, '2026-11-22T10:00:00.000Z');

      for (let index = 0; index < 101; index++) {
        const at = new Date(Date.UTC(2026, 10, 22, 10, stack, index % 60, index)).toISOString();

        await addMessage(busy, 'user', text(`${'heron '.repeat(7 - stack)}${stack} ${index}`), at);
      }
    }

    ids.aliceCalm = await createChat(alice, 'Calm', '2026-11-23T10:00:00.000Z');

    await addMessage(
      ids.aliceCalm,
      'user',
      text('We went over the heron budget and many other long things in detail today.'),
      '2026-11-23T10:00:00.000Z',
    );
  });

  afterAll(async () => {
    await model?.close();
    await harness.close();
  });

  it('gives both tools only to the agent with chatSearch, and reserves their slugs', async () => {
    expect(toolsOf(agentSlug).map(({ slug }) => slug)).toEqual(['chat_search', 'chat_read']);
    expect(toolsOf(plainAgentSlug).map(({ slug }) => slug)).toEqual([]);

    await expect(harness.boot({ chatSearch: true, tools: [shadow as never] })).rejects.toThrow(
      "Tool slug 'chat_search' is reserved for agent chat search.",
    );

    frogbot = await harness.boot({ chatSearch: true });
  });

  it('finds messages stored before chatSearch was on, from text parts only', async () => {
    const result = await run('chat_search', { query: 'net 30' }, alice);

    expect(result).toContain(`chat ${ids.aliceOld} · "Quarterly planning" · 2026-09-01 · message `);
    expect(result).toContain('Acme pays net 30 under the pelican contract.');
    expect(await run('chat_search', { query: 'zebrafinch' }, alice)).toBe('No matching chats.');
  });

  it("never shows another person's chats in search or read", async () => {
    const mine = await run('chat_search', { query: 'pelican' }, alice);
    const theirs = await run('chat_search', { query: 'pelican' }, bob);

    expect(mine).not.toContain(`chat ${ids.bob} `);
    expect(mine).not.toContain('Bob');
    expect(theirs).toContain(`chat ${ids.bob} `);
    expect(theirs).not.toContain(`chat ${ids.aliceOld} `);

    const bobMessage = /message (\S+)/.exec(theirs)![1];

    expect(await run('chat_read', { chat: ids.bob, around: bobMessage }, alice)).toBe(
      `No message ${bobMessage} in chat ${ids.bob} that you can read.`,
    );
  });

  it('fills the other old messages when one old message fails to save', async () => {
    const result = await run('chat_search', { query: 'osprey' }, alice);

    expect(result).toContain(`chat ${ids.aliceLegacy} `);
    expect(result).toContain('osprey two');
  });

  it('finds every matching chat when one chat holds more matches than a page of candidates', async () => {
    const result = await run('chat_search', { query: 'kestrel' }, alice);

    expect(result).toContain(`chat ${ids.aliceBusy} `);
    expect(result).toContain(`chat ${ids.aliceQuiet} `);
  });

  it('finds every matching chat when many chats each fill a page of candidates', async () => {
    const result = await run('chat_search', { query: 'heron', limit: 25 }, alice);

    expect(result.match(/^- chat /gm)).toHaveLength(7);
    expect(result).toContain(`chat ${ids.aliceCalm} `);
  });

  it('finds a chat by its title alone and points at its first message', async () => {
    const result = await run('chat_search', { query: 'marmalade' }, alice);

    expect(result).toContain(`chat ${ids.aliceTitled} · "Marmalade launch"`);
    expect(result).toContain('Title: Marmalade launch');
    expect(result).toMatch(/· message m-\d+/);
  });

  it('finds and reads history that compaction hid from the model', async () => {
    const result = await run('chat_search', { query: 'walrus' }, alice);

    expect(result).toContain(`chat ${ids.aliceCompacted} `);

    const message = /message (\S+)/.exec(result)![1];
    const window = await run('chat_read', { chat: ids.aliceCompacted, around: message }, alice);

    expect(window).toContain('The walrus budget is 4000.');
    expect(window).toContain('Next topic.');
    expect(window).not.toContain('Budget agreed.');
  });

  it('narrows by date and leaves out the chat the agent runs in', async () => {
    const all = await run('chat_search', { query: 'pelican' }, alice);
    const early = await run('chat_search', { query: 'pelican', to: '2026-10-01' }, alice);
    const late = await run('chat_search', { query: 'pelican', from: '2026-11-15' }, alice);
    const here = await run('chat_search', { query: 'pelican' }, alice, ids.aliceRecent);

    expect(all).toContain(`chat ${ids.aliceOld} `);
    expect(all).toContain(`chat ${ids.aliceRecent} `);
    expect(early).toContain(`chat ${ids.aliceOld} `);
    expect(early).not.toContain(`chat ${ids.aliceRecent} `);
    expect(late).toContain(`chat ${ids.aliceRecent} `);
    expect(late).not.toContain(`chat ${ids.aliceOld} `);
    expect(here).toContain(`chat ${ids.aliceOld} `);
    expect(here).not.toContain(`chat ${ids.aliceRecent} `);
  });

  it('reads at most 40 messages in order and cuts each part at 2000 characters', async () => {
    const hit = await run('chat_search', { query: 'ostrich' }, alice);
    const around = /message (\S+)/.exec(hit)![1];

    const byDefault = await run('chat_read', { chat: ids.aliceLong, around }, alice);
    const widest = await run(
      'chat_read',
      { chat: ids.aliceLong, around, before: 39, after: 39 },
      alice,
    );

    const count = (value: string) => value.match(/^\[m-\d+\] /gm)?.length ?? 0;

    expect(count(byDefault)).toBe(21);
    expect(byDefault.indexOf('filler 15')).toBeLessThan(byDefault.indexOf('ostrich'));
    expect(byDefault.indexOf('ostrich')).toBeLessThan(byDefault.indexOf('filler 35'));
    expect(byDefault).toContain(`ostrich ${'x'.repeat(1992)}…`);
    expect(byDefault).not.toContain('x'.repeat(1993));
    expect(count(widest)).toBe(40);
  });

  it('cuts a part with line breaks at 2000 characters', async () => {
    const chat = await createChat(alice, 'Lines', '2026-11-12T10:00:00.000Z');
    const lines = ['A', 'B', 'C'].map((mark) => `${mark}${mark.toLowerCase().repeat(1499)}`);
    const around = await addMessage(chat, 'user', text(`lynx ${lines.join('\n')}`));
    const window = await run('chat_read', { chat, around, before: 0, after: 0 }, alice);

    expect(window).toContain(`B${'b'.repeat(493)}…`);
    expect(window).not.toContain('Cc');
  });

  it('runs in a real turn and leaves out the chat that turn runs in', async () => {
    model.reset();

    model.respond(
      { toolCalls: [{ id: 'call-search', name: 'chat_search', input: { query: 'pelican' } }] },
      { text: 'Found it.' },
    );

    const turn = (await local().agents[agentSlug].streamMessage({
      req: await local().createRequest({ user: alice }),
      prompt: 'Find the pelican contract.',
      clientTools: { kinds: [], approval: true },
    })) as { persistence: Promise<void> };

    await turn.persistence;

    const tool = (model.requests[1]?.messages ?? [])
      .filter(({ role }) => role === 'tool')
      .map(({ content }) => (typeof content === 'string' ? content : JSON.stringify(content)))
      .join('\n');

    expect(tool).toContain(`chat ${ids.aliceOld} `);
    expect(tool).not.toContain('Find the pelican contract.');
    expect(tool).not.toContain(`chat ${ids.bob} `);
  });

  it('finds the words a turn writes after a tool call', async () => {
    model.reset();

    model.respond(
      { toolCalls: [{ id: 'call-miss', name: 'chat_search', input: { query: 'nothingmatches' } }] },
      { text: 'The flamingo plan is approved.' },
    );

    const turn = (await local().agents[agentSlug].streamMessage({
      req: await local().createRequest({ user: alice }),
      prompt: 'Look it up.',
      clientTools: { kinds: [], approval: true },
    })) as { persistence: Promise<void> };

    await turn.persistence;

    expect(await run('chat_search', { query: 'flamingo' }, alice)).toContain(
      'The flamingo plan is approved.',
    );
  });
});
