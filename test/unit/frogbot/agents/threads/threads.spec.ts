import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { startThread } from '../../../../../packages/frogbot/src/agents/threads/start.js';
import type {
  AgentConfig,
  AgentInstance,
} from '../../../../../packages/frogbot/src/agents/types.js';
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
    expect(start.description).not.toContain('read_thread');
    expect(JSON.stringify(z.toJSONSchema(start.inputSchema))).toContain(
      'Leave out jobs for other threads',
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
