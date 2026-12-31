import type { UIMessageChunk } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { consultChain } from '../../../../packages/frogbot/src/agents/askAgent/chain.js';
import { runConsult } from '../../../../packages/frogbot/src/agents/askAgent/run.js';
import {
  type AskAgentInput,
  askAgentTool,
} from '../../../../packages/frogbot/src/agents/askAgent/tool.js';
import type { AgentConfig, AgentInstance } from '../../../../packages/frogbot/src/agents/types.js';
import { summarizeRuns } from '../../../../packages/frogbot/src/chat/turn/summaries.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import type { Tool, ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const { streamTurn } = vi.hoisted(() => ({ streamTurn: vi.fn() }));

vi.mock('../../../../packages/frogbot/src/chat/turn/streamTurn.js', () => ({ streamTurn }));

vi.mock('../../../../packages/frogbot/src/chat/chatContext.js', () => ({
  resolveChatContext: () => Promise.resolve({ status: 'ready', chatId: 'c1' }),
}));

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

describe('ask_agent summaries', () => {
  const reviewer = { slug: 'review', name: 'Reviewer' };
  const tool = askAgentTool({ targets: [reviewer, { slug: 'builder' }] });
  const answered = { answer: 'Private review', chatId: 1, sources: [] };
  const failed = { error: 'Private error', chatId: 1 };

  function summarize(...results: [string, unknown][]) {
    const warn = vi.fn();
    const summaries = summarizeRuns({
      parts: results.map(([agent, output], index) => ({
        type: 'tool-ask_agent',
        toolCallId: String(index),
        state: 'output-available',
        input: { agent, message: 'Private prompt' },
        output,
      })),
      tools: new Map([[tool.slug, tool]]),
      i18n: { language: 'en' } as Parameters<typeof summarizeRuns>[0]['i18n'],
      logger: { warn } as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(warn).not.toHaveBeenCalled();

    return Object.values(summaries);
  }

  it('names a configured responder without claiming approval', () => {
    expect(summarize(['review', answered])).toEqual(['Received a reply from Reviewer']);
    expect(summarize(['builder', answered])).toEqual(['Received a reply']);
    expect(summarize(['private-slug', answered])).toEqual(['Received a reply']);
    expect(summarize(['private-slug', answered], ['review', answered])).toEqual([
      'Received 2 replies',
    ]);
  });

  it('counts follow-ups separately from responders and failed asks', () => {
    expect(summarize(['review', answered], ['review', answered], ['builder', failed])).toEqual([
      'Received 2 replies from Reviewer, 1 failed',
    ]);
    expect(summarize(['review', answered], ['builder', { ...answered, chatId: 2 }])).toEqual([
      'Received 2 replies from 2 agents',
    ]);
  });

  it('requires an answer even when an error has a chat ID', () => {
    expect(summarize(['review', failed])).toEqual(['Received no reply']);
    expect(summarize(['review', undefined])).toEqual(['1 result unconfirmed']);
    expect(summarize(['review', { ...answered, answer: ' ' }])).toEqual(['1 result unconfirmed']);
  });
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

  it('lists an agent with no description as one to ask only when the person names it', () => {
    const result = sanitize(
      config([agent('coordinator', { asks: ['finance'] }), agent('finance', { mode: 'subagent' })]),
    );

    const tool = result.agents![0].tools?.find(({ slug }) => slug === 'ask_agent') as Tool;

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

  it('counts depth from a thread, not from the chat that started it', async () => {
    const { req } = fakeRequest([
      { id: 'top', agent: 'a' },
      { id: 't1', agent: 'b', parentChat: 'top', kind: 'thread' },
      { id: 'c1', agent: 'c', parentChat: 't1', kind: 'consult' },
    ]);

    await expect(consultChain({ req, chatId: 't1' })).resolves.toEqual({
      depth: 0,
      agents: new Set(['b']),
      agent: 'b',
    });
    await expect(consultChain({ req, chatId: 'c1' })).resolves.toEqual({
      depth: 1,
      agents: new Set(['b', 'c']),
      agent: 'c',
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
    a: instance('a', { asks: ['b'] }),
    b: instance('b', { mode: 'subagent', asks: ['a'] }),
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

describe('runConsult reply', () => {
  const agents = {
    a: instance('a', { asks: ['b'] }),
    b: { ...instance('b', { mode: 'subagent' }), aiAgent: { tools: {} } } as AgentInstance,
  };

  function consult(chunks: UIMessageChunk[], persistence = Promise.resolve()) {
    void persistence.catch(() => {});

    streamTurn.mockResolvedValue({
      uiMessageStream: new ReadableStream({
        start(controller) {
          chunks.forEach((chunk) => controller.enqueue(chunk));
          controller.close();
        },
      }),
      persistence,
    });

    const { req } = fakeRequest([{ id: 'top', agent: 'a' }], { agents });

    return runConsult(
      { agent: 'b', message: 'Hi' },
      { req, agent: { slug: 'a', runId: 'run-1', chatId: 'top' }, overrideAccess: true },
    );
  }

  const toolStep = (toolCallId: string): UIMessageChunk[] => [
    { type: 'start-step' },
    { type: 'text-start', id: `t-${toolCallId}` },
    { type: 'text-delta', id: `t-${toolCallId}`, delta: 'Looking.' },
    { type: 'text-end', id: `t-${toolCallId}` },
    { type: 'tool-input-available', toolCallId, toolName: 'lookup', input: {} },
    { type: 'tool-output-available', toolCallId, output: { rows: ['row'] } },
    { type: 'finish-step' },
  ];

  const answerStep = (deltas: string[]): UIMessageChunk[] => [
    { type: 'start-step' },
    { type: 'reasoning-start', id: 'r' },
    { type: 'reasoning-delta', id: 'r', delta: 'Hidden thought.' },
    { type: 'reasoning-end', id: 'r' },
    { type: 'text-start', id: 'answer' },
    ...deltas.map((delta) => ({ type: 'text-delta' as const, id: 'answer', delta })),
    { type: 'text-end', id: 'answer' },
    { type: 'finish-step' },
  ];

  const start: UIMessageChunk = { type: 'start', messageId: 'reply-1' };
  const finish: UIMessageChunk = { type: 'finish', messageMetadata: { usage: {} } };

  afterEach(() => vi.restoreAllMocks());

  it('copies the reply no more often when the answer has more tokens', async () => {
    const clone = vi.spyOn(globalThis, 'structuredClone');
    const copies = async (tokens: number) => {
      clone.mockClear();

      const deltas = Array.from({ length: tokens }, () => 'word ');

      await expect(
        consult([start, ...toolStep('1'), ...answerStep(deltas), finish]),
      ).resolves.toMatchObject({ answer: deltas.join('') });

      return clone.mock.calls.length;
    };

    expect(await copies(200)).toBe(await copies(2));
  });

  it('answers with the text after the last tool call, and its sources', async () => {
    const source = { collection: 'notes', id: 7 };

    await expect(
      consult([
        start,
        {
          type: 'source-document',
          sourceId: 's',
          mediaType: 'text/plain',
          title: 'Notes',
          providerMetadata: { frogbot: source },
        },
        ...toolStep('1'),
        ...answerStep(['Fri', 'days.']),
        finish,
      ]),
    ).resolves.toEqual({
      answer: 'Fridays.',
      sources: [{ ...source, title: 'Notes' }],
      chatId: 'c1',
    });
  });

  it('returns every error in the stream, not the text before it', async () => {
    await expect(
      consult([
        start,
        ...answerStep(['Half']),
        { type: 'error', errorText: 'Boom.' },
        { type: 'error', errorText: 'Again.' },
      ]),
    ).resolves.toEqual({ error: 'Boom.\nAgain.', chatId: 'c1' });
  });

  it('returns { error } when the reply could not be saved', async () => {
    await expect(
      consult([start, ...answerStep(['Fridays.']), finish], Promise.reject(new Error('disk'))),
    ).resolves.toEqual({ error: 'The agent failed before it answered.' });
  });
});
