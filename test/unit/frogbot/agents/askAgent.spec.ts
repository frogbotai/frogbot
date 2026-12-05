import { describe, expect, it, vi } from 'vitest';

import { consultChain } from '../../../../packages/frogbot/src/agents/askAgent/chain.js';
import { runConsult } from '../../../../packages/frogbot/src/agents/askAgent/run.js';
import type { AskAgentInput } from '../../../../packages/frogbot/src/agents/askAgent/tool.js';
import type { AgentConfig, AgentInstance } from '../../../../packages/frogbot/src/agents/types.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import type { Tool, ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const agent = (slug: string, extra: Partial<AgentConfig> = {}): AgentConfig => ({
  slug,
  instructions: 'Help',
  ...extra,
});

const config = (agents: AgentConfig[], chat?: unknown): FrogBotConfig => ({
  secret: 'test-secret',
  db: {} as FrogBotConfig['db'],
  collections: [{ slug: 'users', auth: true, fields: [] }],
  ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5', chat } as never,
  agents,
});

describe('asks config', () => {
  it('gives an agent with asks the ask_agent tool, listing each agent it may ask', () => {
    const result = sanitize(
      config([
        agent('coordinator', { asks: ['finance'] }),
        agent('finance', {
          mode: 'subagent',
          profile: { name: 'True Finance', description: 'Answers money questions.' },
        }),
      ]),
    );

    const [coordinator, finance] = result.agents!;
    const tool = coordinator.tools?.find(({ slug }) => slug === 'ask_agent') as Tool;

    expect(tool.description).toContain('- finance (True Finance): Answers money questions.');
    expect(tool.description).toContain('exactly as they wrote them');
    expect(tool.inputSchema.safeParse({ agent: 'finance', message: 'Hi' }).success).toBe(true);
    expect(tool.inputSchema.safeParse({ agent: 'other', message: 'Hi' }).success).toBe(true);
    expect(finance.tools?.some(({ slug }) => slug === 'ask_agent')).toBeFalsy();
  });

  it('tells the model when to ask, when to resume with chatId and what an error means', () => {
    const result = sanitize(
      config([agent('coordinator', { asks: ['finance'] }), agent('finance', { mode: 'subagent' })]),
    );

    const tool = result.agents![0].tools?.find(({ slug }) => slug === 'ask_agent') as Tool;

    expect(tool.description).toContain("falls in a listed agent's area");
    expect(tool.description).toContain('answer yourself when you can');
    expect(tool.description).toContain('Leave `chatId` out to start a fresh consult');
    expect(tool.description).toContain('never present it as an answer');
    expect(tool.description).toContain(
      '- finance: No description. Ask it only when the person names it.',
    );
  });

  it.each([
    [['unknown'], "Agent 'a' asks 'unknown', which is not a configured agent."],
    [['a'], "Agent 'a' asks 'a', which is the agent itself."],
    [['b', 'b'], "Agent 'a' asks 'b', which is listed twice."],
    [['p'], "Agent 'a' asks 'p', which is mode 'primary', so other agents can't ask it."],
    ['b', "Agent 'a' asks must be an array of agent slugs."],
  ])('rejects asks %j', (asks, message) => {
    const agents = [
      agent('a', { asks: asks as never }),
      agent('b'),
      agent('p', { mode: 'primary' }),
    ];

    expect(() => sanitize(config(agents))).toThrow(`[frogbot] ${message}`);
  });

  it('rejects an app tool named ask_agent on an agent with asks', () => {
    const tool = { slug: 'ask_agent', description: 'Mine', inputSchema: {}, execute: () => null };

    expect(() =>
      sanitize(config([agent('a', { asks: ['b'], tools: [tool as never] }), agent('b')])),
    ).toThrow("[frogbot] Tool slug 'ask_agent' is reserved for agent `asks`.");
  });

  it.each([0, 1.5, 'two'])('rejects ai.chat.asks.depth %j', (depth) => {
    expect(() => sanitize(config([agent('a')], { asks: { depth } }))).toThrow(
      '[frogbot] `ai.chat.asks.depth` must be a whole number of at least 1.',
    );
  });
});

type Chat = { id: string; agent: string; parentChat?: string; kind?: string; trashed?: boolean };

function fakeRequest(
  chats: Chat[],
  { depth, agents = {} }: { depth?: number; agents?: Record<string, AgentInstance> } = {},
) {
  const byId = new Map(chats.map((chat) => [chat.id, chat]));
  const findByID = vi.fn(({ id, trash }: { id: string; trash?: boolean }) => {
    const chat = byId.get(id);

    return Promise.resolve(chat && (trash || !chat.trashed) ? chat : null);
  });

  const req = {
    user: { id: 'user-1' },
    frogbot: {
      findByID,
      agents,
      logger: { error: vi.fn() },
      config: {
        chat: { enabled: true, chatsSlug: 'chats' },
        ai: depth === undefined ? {} : { chat: { asks: { depth } } },
      },
    },
  } as unknown as FrogBotRequest;

  return { req, findByID };
}

function instance(slug: string, config: Partial<AgentConfig> = {}): AgentInstance {
  return { slug, config: { slug, ...config } } as unknown as AgentInstance;
}

describe('consultChain', () => {
  const chats: Chat[] = [
    { id: 'top', agent: 'a' },
    { id: 'c1', agent: 'b', parentChat: 'top', kind: 'consult' },
    { id: 'c2', agent: 'c', parentChat: 'c1', kind: 'consult' },
  ];

  it('counts the consults above a chat and collects their agents', async () => {
    const { req } = fakeRequest(chats);

    await expect(consultChain({ req, chatId: 'top' })).resolves.toEqual({
      depth: 0,
      agents: new Set(['a']),
      agent: 'a',
    });
    await expect(consultChain({ req, chatId: 'c2' })).resolves.toEqual({
      depth: 2,
      agents: new Set(['a', 'b', 'c']),
      agent: 'c',
    });
  });

  it('walks through a trashed parent chat', async () => {
    const { req } = fakeRequest([{ ...chats[0], trashed: true }, ...chats.slice(1)]);

    await expect(consultChain({ req, chatId: 'c1' })).resolves.toEqual({
      depth: 1,
      agents: new Set(['a', 'b']),
      agent: 'b',
    });
  });

  it('stops one hop past the depth limit', async () => {
    const { req, findByID } = fakeRequest(chats, { depth: 1 });

    expect((await consultChain({ req, chatId: 'c2' })).depth).toBe(2);
    expect(findByID).toHaveBeenCalledTimes(3);

    findByID.mockClear();
    const looped = fakeRequest([{ id: 'x', agent: 'a', parentChat: 'x' }], { depth: 1 });

    expect((await consultChain({ req: looped.req, chatId: 'x' })).depth).toBe(2);
  });
});

describe('runConsult refusals', () => {
  const agents = {
    a: instance('a', { asks: ['b', 'p'] }),
    b: instance('b', { mode: 'subagent', asks: ['a'] }),
    p: instance('p', { mode: 'primary' }),
  };

  const ctx = (req: FrogBotRequest, slug: string, chatId?: string): ToolCtx => ({
    req,
    agent: { slug, runId: 'run-1', ...(chatId === undefined ? {} : { chatId }) },
    overrideAccess: false,
  });

  const ask = (input: Partial<AskAgentInput>): AskAgentInput => ({
    agent: 'b',
    message: 'What is our runway?',
    ...input,
  });

  it.each([
    [
      'an agent outside asks',
      'a',
      'top',
      { agent: 'c' },
      "You can't ask agent 'c'. Use a slug from the ask_agent tool's list.",
    ],
    ['a primary agent', 'a', 'top', { agent: 'p' }, "Agent 'p' is mode 'primary'"],
    ['a run with no chat', 'a', undefined, {}, 'ask_agent needs a chat'],
    ['a chat at the depth limit', 'b', 'c1', { agent: 'a' }, 'as many consults deep'],
  ] as const)('returns { error } for %s', async (_, slug, chatId, input, error) => {
    const { req } = fakeRequest(
      [
        { id: 'top', agent: 'a' },
        { id: 'c1', agent: 'b', parentChat: 'top', kind: 'consult' },
      ],
      { depth: 1, agents },
    );

    const result = await runConsult(ask(input), ctx(req, slug, chatId));

    expect(result).toEqual({ error: expect.stringContaining(error) });
  });

  it('refuses A asking B asking A', async () => {
    const { req } = fakeRequest(
      [
        { id: 'top', agent: 'a' },
        { id: 'c1', agent: 'b', parentChat: 'top', kind: 'consult' },
      ],
      { depth: 3, agents },
    );

    await expect(runConsult(ask({ agent: 'a' }), ctx(req, 'b', 'c1'))).resolves.toEqual({
      error: "Agent 'a' is already in this chain of consults.",
    });
  });

  it('refuses an ask from an agent running on another agent’s chat', async () => {
    const { req } = fakeRequest([{ id: 'top', agent: 'general' }], { depth: 3, agents });

    await expect(runConsult(ask({}), ctx(req, 'a', 'top'))).resolves.toEqual({
      error: "ask_agent runs only in a chat that belongs to agent 'a'.",
    });
  });

  it('returns { error } when the asked agent refuses the person', async () => {
    const denied = { ...agents, b: instance('b', { mode: 'subagent', access: () => false }) };
    const { req } = fakeRequest([{ id: 'top', agent: 'a' }], { agents: denied });

    await expect(runConsult(ask({}), ctx(req, 'a', 'top'))).resolves.toEqual({
      error: "Access denied for agent 'b'.",
    });
  });

  it('refuses to resume a consult that another chat started', async () => {
    const { req } = fakeRequest(
      [
        { id: 'top', agent: 'a' },
        { id: 'other', agent: 'a' },
        { id: 'c1', agent: 'b', parentChat: 'other', kind: 'consult' },
      ],
      { agents },
    );

    await expect(runConsult(ask({ chatId: 'c1' }), ctx(req, 'a', 'top'))).resolves.toEqual({
      error: "Chat 'c1' is not a consult with 'b' from this chat.",
    });
  });
});
