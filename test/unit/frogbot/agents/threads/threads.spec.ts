import { describe, expect, it, vi } from 'vitest';

import { startThread } from '../../../../../packages/frogbot/src/agents/threads/start.js';
import { threadTools } from '../../../../../packages/frogbot/src/agents/threads/tools.js';
import type {
  AgentConfig,
  AgentInstance,
} from '../../../../../packages/frogbot/src/agents/types.js';
import {
  type RunPart,
  summarizeRuns,
} from '../../../../../packages/frogbot/src/chat/turn/summaries.js';
import { sanitize } from '../../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../../packages/frogbot/src/config/types.js';
import type { Tool, ToolCtx } from '../../../../../packages/frogbot/src/tools/types.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

const THREAD_TOOLS = ['start_thread', 'list_threads', 'read_thread', 'message_thread'];

const agent = (slug: string, extra: Partial<AgentConfig> = {}): AgentConfig => ({
  slug,
  instructions: 'Help',
  ...extra,
});

const config = (agents: AgentConfig[]): FrogBotConfig => ({
  secret: 'test-secret',
  db: {} as FrogBotConfig['db'],
  collections: [{ slug: 'users', auth: true, fields: [] }],
  ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5' } as never,
  agents,
});

const toolSlugs = (config: { tools?: readonly { slug: string }[] }) =>
  (config.tools ?? []).map(({ slug }) => slug);

describe('thread summaries', () => {
  const tools = new Map(
    threadTools({ targets: [{ slug: 'builder' }] }).map((tool) => [tool.slug, tool]),
  );

  const error = { error: 'Access to the private repository was denied.' };
  const api = { threadId: 1, status: 'working' };
  const web = { threadId: 2, status: 'working' };

  function summarize(parts: RunPart[]) {
    const warn = vi.fn();
    const summaries = summarizeRuns({
      parts: parts.map((part, i) => ({
        state: 'output-available',
        toolCallId: String(i),
        input: { message: 'Private instructions', title: String(i) },
        ...part,
      })),
      tools,
      i18n: { language: 'en' } as Parameters<typeof summarizeRuns>[0]['i18n'],
      logger: { warn } as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(warn).not.toHaveBeenCalled();

    return Object.values(summaries);
  }

  it('names the work once per thread, even when a start is replayed', () => {
    expect(
      summarize([
        { type: 'tool-start_thread', output: api },
        { type: 'tool-start_thread', output: web },
        {
          type: 'tool-start_thread',
          input: { message: 'Private instructions', title: '1' },
          output: { ...web, status: 'done' },
        },
      ]),
    ).toEqual(['Started 2 threads']);
  });

  it('groups repeated checks by thread and leaves private replies out', () => {
    expect(
      summarize([
        { type: 'tool-list_threads', output: { threads: [api, web] } },
        { type: 'tool-read_thread', output: api },
        { type: 'tool-read_thread', output: { ...api, status: 'done', answer: 'Private reply' } },
      ]),
    ).toEqual(['Listed 2 threads, checked a thread']);
  });

  it('counts separate messages to the same worker and distinguishes queued work', () => {
    expect(
      summarize([
        { type: 'tool-message_thread', output: { threadId: 1, sent: 'started' } },
        { type: 'tool-message_thread', output: { threadId: 1, sent: 'queued' } },
        { type: 'tool-message_thread', output: { threadId: 1, sent: 'queued' } },
        { type: 'tool-message_thread', output: { ...error, code: 'thread.turn-changed' } },
      ]),
    ).toEqual(['Sent a message, queued 2 messages, 1 failed']);
  });

  it('distinguishes the number of messages from the number of destinations', () => {
    const send = (threadId: number) => ({
      type: 'tool-message_thread',
      output: { threadId, sent: 'started' },
    });

    expect(summarize([send(1), send(2), send(2)])).toEqual(['Sent 3 messages to 2 threads']);
  });

  it('does not mistake a failed worker for an unsuccessful read', () => {
    expect(summarize([{ type: 'tool-read_thread', output: { ...api, status: 'failed' } }])).toEqual(
      ['Checked a thread'],
    );
  });

  it('counts distinct calls with identical message text, even to the same thread', () => {
    const input = { threadId: 1, message: 'Please continue.' };
    const message = {
      type: 'tool-message_thread',
      input,
      output: { threadId: 1, sent: 'started' },
    };

    const refused = { ...message, output: error };

    expect(summarize([message, message])).toEqual(['Sent 2 messages']);
    expect(summarize([refused, refused])).toEqual(['2 attempts to send a message failed']);
  });

  it.each([
    ['start_thread', 'Couldn’t start a thread'],
    ['list_threads', 'Couldn’t list threads'],
    ['read_thread', 'Couldn’t check a thread'],
    ['message_thread', 'Couldn’t send a message'],
  ])('does not claim success for a refused %s call', (slug, words) => {
    expect(summarize([{ type: 'tool-' + slug, output: error }])).toEqual([words]);
  });

  it('makes partial failures explicit and excludes running, denied and failed tool cards', () => {
    expect(
      summarize([
        { type: 'tool-start_thread', output: api },
        { type: 'tool-start_thread', output: error },
        { type: 'tool-start_thread', state: 'input-available' },
        { type: 'tool-start_thread', state: 'output-denied' },
        { type: 'tool-start_thread', state: 'output-error' },
      ]),
    ).toEqual(['Started a thread, 1 failed']);
  });

  it('distinguishes empty results, repeated lists and missing results', () => {
    const list = { type: 'tool-list_threads', output: { threads: [] } };

    expect(summarize([list])).toEqual(['Found no matching threads']);
    expect(summarize([list, list])).toEqual(['Listed threads 2 times']);
    expect(summarize([{ type: 'tool-message_thread' }])).toEqual(['1 result unconfirmed']);
  });
});

describe('coordinator config', () => {
  it('gives a coordinator the four thread tools, listing each agent a thread can run', () => {
    const [coordinator, builder] = sanitize(
      config([
        agent('coordinator', { coordinator: ['builder', 'coordinator'] }),
        agent('builder', {
          mode: 'subagent',
          profile: { name: 'Builder', description: 'Runs the build.' },
        }),
      ]),
    ).agents!;

    expect(coordinator.coordinator).toEqual({ agents: ['builder', 'coordinator'] });
    expect(toolSlugs(coordinator)).toEqual(THREAD_TOOLS);
    expect(toolSlugs(builder)).toEqual([]);

    const start = coordinator.tools!.find(({ slug }) => slug === 'start_thread') as Tool;

    expect(start.description).toContain('- builder (Builder): Runs the build.');
    expect(start.description).toContain(
      '- coordinator: No description. Start it only when the person names it.',
    );
    expect(start.resumable).toBe(true);
    expect(
      start.inputSchema.safeParse({ agent: 'builder', title: 'Build', prompt: 'Run it.' }).success,
    ).toBe(true);
    expect(
      start.inputSchema.safeParse({ agent: 'builder', title: 'x'.repeat(81), prompt: 'Run it.' })
        .success,
    ).toBe(false);
  });

  it('defaults message_thread to queue, and takes steer and an expected turn', () => {
    const [coordinator] = sanitize(
      config([agent('coordinator', { coordinator: { agents: ['builder'] } }), agent('builder')]),
    ).agents!;

    const message = coordinator.tools!.find(({ slug }) => slug === 'message_thread') as Tool;

    expect(message.inputSchema.parse({ threadId: 1, message: 'Go on.' })).toEqual({
      threadId: 1,
      message: 'Go on.',
      delivery: 'queue',
    });
    expect(
      message.inputSchema.safeParse({ threadId: 't', message: 'Stop.', delivery: 'interrupt' })
        .success,
    ).toBe(false);
  });

  it.each([
    [{ agents: ['unknown'] }, "names 'unknown', which is not a configured agent."],
    [{ agents: ['b', 'b'] }, "names 'b', which is listed twice."],
    [{ agents: [] }, 'needs at least one agent.'],
    [['unknown'], "names 'unknown', which is not a configured agent."],
    [[], 'needs at least one agent.'],
    [{ agents: 'b' }, 'must be an array of agent slugs or `{ agents: [...] }`.'],
    [true, 'must be an array of agent slugs or `{ agents: [...] }`.'],
    [null, 'must be an array of agent slugs or `{ agents: [...] }`.'],
    [{ agents: ['b'], maxActive: 0 }, '`maxActive` must be a whole number of 1 or more.'],
    [{ agents: ['b'], maxActive: 2.5 }, '`maxActive` must be a whole number of 1 or more.'],
    [{ agents: ['b'], maxWakes: 0 }, '`maxWakes` must be a whole number of 1 or more.'],
  ])('rejects coordinator %j', (coordinator, message) => {
    expect(() =>
      sanitize(config([agent('a', { coordinator: coordinator as never }), agent('b')])),
    ).toThrow(`[frogbot] Agent 'a' coordinator ${message}`);
  });

  it('rejects a thread for an agent only people may start', () => {
    expect(() =>
      sanitize(
        config([
          agent('lead', { coordinator: ['builder'] }),
          agent('builder', { mode: 'primary' }),
        ]),
      ),
    ).toThrow(
      "[frogbot] Agent 'lead' coordinator names 'builder', which is mode 'primary', so other agents can't start it.",
    );
  });

  it('rejects an app tool named like a thread tool', () => {
    const tool = { slug: 'read_thread', description: 'Mine', inputSchema: {}, execute: () => null };

    expect(() =>
      sanitize(config([agent('a', { coordinator: ['b'], tools: [tool as never] }), agent('b')])),
    ).toThrow("[frogbot] Tool slug 'read_thread' is reserved for agent `coordinator`.");
  });
});

type Chat = { id: string; agent: string; kind?: string; parentChat?: string; user?: string };

function fakeRequest(chats: Chat[], agents: Record<string, AgentInstance>): FrogBotRequest {
  const byId = new Map(chats.map((chat) => [chat.id, chat]));

  return {
    user: { id: 'user-1' },
    context: {},
    frogbot: {
      findByID: vi.fn(({ id }: { id: string }) => Promise.resolve(byId.get(id) ?? null)),
      agents,
      logger: { error: vi.fn() },
      config: { chat: { enabled: true, chatsSlug: 'chats' }, ai: {} },
    },
  } as unknown as FrogBotRequest;
}

function instance(slug: string, config: Partial<AgentConfig> = {}): AgentInstance {
  return { slug, config: { slug, ...config } } as unknown as AgentInstance;
}

describe('start_thread refusals', () => {
  const agents = {
    coordinator: instance('coordinator', { coordinator: { agents: ['builder'] } }),
    builder: instance('builder'),
  };

  const chats: Chat[] = [
    { id: 'own', agent: 'coordinator' },
    { id: 'thread', agent: 'coordinator', kind: 'thread', parentChat: 'own' },
    { id: 'consult', agent: 'coordinator', kind: 'consult', parentChat: 'own' },
    { id: 'other', agent: 'builder' },
  ];

  const ctx = (chatId?: string): ToolCtx => ({
    req: fakeRequest(chats, agents),
    agent: { slug: 'coordinator', runId: 'run-1', toolCallId: 'call-1', chatId },
    overrideAccess: false,
  });

  it.each([
    ['an agent outside threads', 'own', 'other', "You can't start a thread with agent 'other'"],
    ['a run with no chat', undefined, 'builder', "Threads start only from a person's own chat."],
    [
      'a thread, so depth stays 1',
      'thread',
      'builder',
      "Threads start only from a person's own chat.",
    ],
    ['a consult', 'consult', 'builder', "Threads start only from a person's own chat."],
    ["another agent's chat", 'other', 'builder', "Threads start only from a person's own chat."],
  ] as const)('returns { error } for %s, and creates nothing', async (_, chatId, target, error) => {
    const result = await startThread(
      { agent: target, title: 'Build', prompt: 'Run the build.' },
      ctx(chatId),
    );

    expect(result).toEqual({ error: expect.stringContaining(error) });
  });
});
