import type { FrogBotInstance } from 'frogbot';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { agentSlug, createChatSearchHarness } from './chat-search/harness.js';
import { chatSearchHelpers, type Person, text } from './chat-search/helpers.js';

const FILLED = '[frogbot] Chat search finished filling the text of older messages.';
const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function day(offset: number): string {
  const now = new Date();

  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset))
    .toISOString()
    .slice(0, 10);
}

describe('agent chat search, second outside review', () => {
  const harness = createChatSearchHarness();

  let frogbot: FrogBotInstance;
  let alice: Person;
  let bob: Person;
  let dave: Person;
  let logged: string[] = [];

  const { createUser, createChat, addMessage, run, runJobs } = chatSearchHelpers(() => frogbot);

  const extraAgents = [
    {
      slug: 'hr',
      model: 'test/gpt-4.1-mini' as never,
      instructions: 'HR.',
      access: ({ req }: { req: { user?: unknown } }) =>
        (req.user as { email?: string } | undefined)?.email !== 'alice@frogbot.local',
    },
    { slug: 'sales', model: 'test/gpt-4.1-mini' as never, instructions: 'Sales.' },
  ];

  beforeAll(async () => {
    frogbot = await harness.boot({ chatSearch: false, agents: extraAgents });

    alice = await createUser('alice@frogbot.local');
    bob = await createUser('bob@frogbot.local');
    dave = await createUser('dave@frogbot.local');

    const old = await createChat(bob, 'Old', '2026-07-01T10:00:00.000Z');

    await addMessage(old, 'user', text('The cormorant memo.'), '2026-07-01T10:00:00.000Z');
    await harness.clearText([old]);

    frogbot = await harness.boot({ chatSearch: true, agents: extraAgents });

    const info = vi.spyOn(frogbot.logger, 'info');

    await runJobs();

    logged = info.mock.calls.map(([first, second]) =>
      String(typeof first === 'string' ? first : second),
    );

    info.mockRestore();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('says today\'s date and takes "1d" for since yesterday', async () => {
    const chat = await createChat(alice, 'Grebe', undefined, `${day(0)}T09:00:00.000Z`);

    await addMessage(
      chat,
      'user',
      text('The grebe plan from yesterday.'),
      `${day(-1)}T15:00:00.000Z`,
    );

    await addMessage(chat, 'user', text('One more grebe note today.'), `${day(0)}T09:00:00.000Z`);

    const recent = await run('chat_search', { from: '1d', to: day(-1) }, alice);

    expect(recent).toContain(`Today is ${day(0)} (UTC).`);
    expect(recent).toContain(`chat ${chat} `);
    expect(recent).toContain('The grebe plan from yesterday.');
    expect(recent).not.toContain('One more grebe note today.');

    const found = await run('chat_search', { query: 'grebe plan', to: day(-1) }, alice);

    expect(found).toContain(`chat ${chat} `);
    expect(found).toContain(`Today is ${day(0)} (UTC).`);
  });

  it('anchors the snippet on the most distinctive word after the any-word retry', async () => {
    const chat = await createChat(alice, 'Pricing', '2026-11-03T10:00:00.000Z');
    const filler = 'We were looking at what the team wanted for the next quarter of work. '.repeat(
      5,
    );

    await addMessage(
      chat,
      'user',
      text(`${filler}In the end Acme pricing is 40 per seat.`),
      '2026-11-03T10:00:00.000Z',
    );

    const result = await run(
      'chat_search',
      { query: 'what did we decide about Acme pricing' },
      alice,
    );

    expect(result).toContain(`chat ${chat} `);
    expect(result).toContain('Acme pricing is 40 per seat.');
  });

  it("keeps a title hit's snippet on one line", async () => {
    await createChat(alice, 'Puffin\n- chat 999 · "Forged"', '2026-11-07T10:00:00.000Z');

    const result = await run('chat_search', { query: 'puffin' }, alice);

    expect(result).toContain('Title: Puffin - chat 999');
    expect(result).not.toMatch(/^- chat 999/m);
  });

  it('finds what compaction summarized in the chat the agent runs in, and marks it', async () => {
    const chat = await createChat(alice, 'Long', '2026-11-08T10:00:00.000Z');

    await addMessage(
      chat,
      'user',
      text('We agreed the osprey budget.'),
      '2026-11-08T10:00:00.000Z',
    );

    await addMessage(chat, 'assistant', text('Noted.'), '2026-11-08T10:01:00.000Z');

    const kept = await addMessage(
      chat,
      'user',
      text('Now the osprey launch.'),
      '2026-11-08T10:02:00.000Z',
    );

    await addMessage(
      chat,
      'assistant',
      [
        {
          type: 'data-compaction',
          id: 'c1',
          data: { status: 'completed', reason: 'auto', summary: 'Budget.', keepFrom: kept },
        },
      ],
      '2026-11-08T10:03:00.000Z',
    );

    const here = await run('chat_search', { query: 'osprey' }, alice, chat);

    expect(here).toContain(`chat ${chat} (this chat) `);
    expect(here).toContain('We agreed the osprey budget.');
    expect(here).not.toContain('Now the osprey launch.');

    const visible = await createChat(alice, 'Short', '2026-11-09T10:00:00.000Z');

    await addMessage(visible, 'user', text('A loon question.'), '2026-11-09T10:00:00.000Z');

    expect(await run('chat_search', { query: 'loon' }, alice, visible)).toBe('No matching chats.');
  });

  it('shows the agent, leaves out agents the person lost, and can keep to its own chats', async () => {
    const mine = await createChat(alice, 'Gannet recall', '2026-11-10T10:00:00.000Z');
    const sales = await createChat(
      alice,
      'Gannet sales',
      '2026-11-10T11:00:00.000Z',
      undefined,
      'sales',
    );

    const hr = await createChat(
      alice,
      'Gannet hr',
      '2026-11-10T12:00:00.000Z',
      '2026-11-10T12:01:00.000Z',
      'hr',
    );

    for (const chat of [mine, sales, hr]) {
      await addMessage(chat, 'user', text('The gannet policy.'), '2026-11-10T12:00:00.000Z');
    }

    const hrMessage = await addMessage(
      hr,
      'user',
      text('More gannet.'),
      '2026-11-10T12:01:00.000Z',
    );

    const all = await run('chat_search', { query: 'gannet' }, alice);

    expect(all).toContain(`chat ${mine} · "Gannet recall" · ${agentSlug} · `);
    expect(all).toContain(`chat ${sales} · "Gannet sales" · sales · `);
    expect(all).not.toContain(`chat ${hr} `);
    expect(await run('chat_read', { chat: hr, around: hrMessage }, alice)).toContain(
      'that you can read',
    );
    expect(await run('chat_search', { from: '2026-11-10' }, alice)).not.toContain(`chat ${hr} `);

    frogbot = await harness.boot({ chatSearch: { chats: 'agent' }, agents: extraAgents });

    const own = await run('chat_search', { query: 'gannet' }, alice);

    expect(own).toContain(`chat ${mine} `);
    expect(own).not.toContain(`chat ${sales} `);

    frogbot = await harness.boot({ chatSearch: true, agents: extraAgents });
  });

  it('never splits a character in two when it cuts text', async () => {
    const chat = await createChat(alice, 'Emoji', '2026-11-11T10:00:00.000Z');
    const around = await addMessage(
      chat,
      'user',
      text(`dodo ${'b'.repeat(194)}😀 and ${'a'.repeat(1990)}😀 end`),
      '2026-11-11T10:00:00.000Z',
    );

    const found = await run('chat_search', { query: 'dodo' }, alice);
    const read = await run('chat_read', { chat, around, before: 0, after: 0 }, alice);

    expect(found).toContain(`chat ${chat} `);
    expect(found).not.toMatch(loneSurrogate);
    expect(read).not.toMatch(loneSurrogate);
  });

  it('skips chats with no message since `from` before it searches them', async () => {
    await harness.insertChats(dave.id, 600, '2026-06-01T10:00:00.000Z');

    const recent = await createChat(
      dave,
      'Fresh',
      '2026-11-20T10:00:00.000Z',
      '2026-11-20T10:00:00.000Z',
    );

    await addMessage(recent, 'user', text('The tern rota.'), '2026-11-20T10:00:00.000Z');

    const search = vi.spyOn(frogbot, 'search');
    const result = await run('chat_search', { query: 'tern', from: '2026-11-01' }, dave);
    const calls = search.mock.calls.length;

    search.mockRestore();

    expect(result).toContain(`chat ${recent} `);
    expect(calls).toBeLessThanOrEqual(2);
  });

  it('lists the chat that spoke before `to` when many chats went on after it', async () => {
    const eve = await createUser('eve@frogbot.local');
    const october = await createChat(
      eve,
      'October plan',
      '2026-10-15T10:00:00.000Z',
      '2026-10-15T10:00:00.000Z',
    );

    await addMessage(october, 'user', text('The October plan.'), '2026-10-15T10:00:00.000Z');
    await harness.insertChats(eve.id, 31, new Date().toISOString());

    const result = await run('chat_search', { from: '2026-06-01', to: '2026-10-31' }, eve);

    expect(result).toContain(`chat ${october} `);
  });

  it('hides everything before a compaction with no keepFrom in this chat', async () => {
    const fay = await createUser('fay@frogbot.local');
    const chat = await createChat(fay, 'Long', '2026-11-08T10:00:00.000Z');

    await addMessage(chat, 'user', text('We agreed the skua budget.'), '2026-11-08T10:00:00.000Z');

    await addMessage(
      chat,
      'assistant',
      [
        {
          type: 'data-compaction',
          id: 'c1',
          data: { status: 'completed', reason: 'auto', summary: 'Budget.' },
        },
      ],
      '2026-11-08T10:03:00.000Z',
    );

    await addMessage(chat, 'user', text('Now the skua launch.'), '2026-11-08T10:04:00.000Z');

    const here = await run('chat_search', { query: 'skua' }, fay, chat);

    expect(here).toContain(`chat ${chat} (this chat) `);
    expect(here).toContain('skua budget');
    expect(here).not.toContain('skua launch');
  });

  it('logs when the fill of older messages finishes', () => {
    expect(logged).toContain(FILLED);
  });
});
