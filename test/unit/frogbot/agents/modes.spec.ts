import { describe, expect, it, vi } from 'vitest';

import { buildAgentEndpoints } from '../../../../packages/frogbot/src/agents/endpoints.js';
import {
  assertCallable,
  getAgentManifest,
  listAgents,
} from '../../../../packages/frogbot/src/agents/service.js';
import type {
  AgentConfig,
  AgentInstance,
  AgentModelId,
} from '../../../../packages/frogbot/src/agents/types.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import { routed } from '../../../__helpers/shared/routed.js';

const MODEL = 'openai/test' as AgentModelId;

const ai = { providers: { openai: true }, routers: {}, access: {} } as unknown as SanitizedAIConfig;

function makeAgent(
  slug: string,
  config: Partial<Pick<AgentConfig, 'access' | 'hidden' | 'mode'>> = {},
): AgentInstance {
  return {
    slug,
    config: {
      slug,
      model: { default: MODEL, options: [MODEL] },
      instructions: 'Help',
      tools: [],
      ...config,
    },
    aiAgent: { tools: {} } as unknown as AgentInstance['aiAgent'],
    generate: vi.fn() as AgentInstance['generate'],
    stream: vi.fn() as AgentInstance['stream'],
    streamMessage: vi.fn() as AgentInstance['streamMessage'],
  };
}

function makeRequest({
  agents,
  chat,
  body,
  slug,
}: {
  agents: AgentInstance[];
  chat?: SanitizedAIConfig['chat'];
  body?: unknown;
  slug?: string;
}): FrogBotRequest {
  const request = new Request(`http://localhost/api/agents/${slug ?? ''}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? { prompt: 'Hello' }),
  });

  return Object.assign(request, {
    routeParams: { slug, chatId: 'chat-1', messageId: 'message-1' },
    user: { id: 'user-1' },
    frogbot: {
      agents: Object.fromEntries(agents.map((agent) => [agent.slug, agent])),
      config: {
        ai: { ...ai, ...(chat ? { chat } : {}) },
        chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' },
      },
      findByID: vi.fn(() => Promise.resolve({ id: 'chat-1', agent: slug, user: 'user-1' })),
      logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    },
  }) as unknown as FrogBotRequest;
}

const slugs = async (req: FrogBotRequest) =>
  (await getAgentManifest({ req })).agents.map(({ slug }) => slug);

describe('agent modes in the chat manifest', () => {
  it('lists primary, all and hidden agents, flags the hidden one, and leaves out subagents', async () => {
    const req = makeRequest({
      agents: [
        makeAgent('coordinator', { mode: 'primary' }),
        makeAgent('helper', { mode: 'subagent' }),
        makeAgent('secret', { hidden: true }),
        makeAgent('writer'),
      ],
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents.map(({ slug, mode, hidden }) => [slug, mode, hidden])).toEqual([
      ['coordinator', 'primary', undefined],
      ['secret', 'all', true],
      ['writer', 'all', undefined],
    ]);
    expect((await listAgents({ req })).map(({ slug }) => slug)).toEqual(['coordinator', 'writer']);
  });

  it('never opens New chat on a hidden agent', async () => {
    const req = makeRequest({
      agents: [makeAgent('secret', { hidden: true }), makeAgent('writer')],
    });

    await expect(getAgentManifest({ req })).resolves.toMatchObject({ defaultAgent: 'writer' });
  });

  it('does not run access rules for subagent agents', async () => {
    const access = vi.fn(() => true);
    const req = makeRequest({ agents: [makeAgent('helper', { mode: 'subagent', access })] });

    await getAgentManifest({ req });

    expect(access).not.toHaveBeenCalled();
  });

  it('the root manifest leaves out the same agents as GET /api/agents, and hidden ones', async () => {
    const blocked = 'openai/blocked' as AgentModelId;
    const locked = makeAgent('locked');

    locked.config.model = { default: blocked, options: [blocked] };

    const req = makeRequest({
      agents: [
        locked,
        makeAgent('helper', { mode: 'subagent' }),
        makeAgent('drafts', { hidden: true }),
        makeAgent('writer'),
      ],
    });

    req.frogbot.config.ai!.access = {
      ...req.frogbot.config.ai!.access,
      generate: ({ model }) => model !== blocked,
    };

    expect((await listAgents({ req })).map(({ slug }) => slug)).toEqual(['writer']);
    expect(await slugs(req)).toEqual(['drafts', 'writer']);
  });

  it('logs, and leaves out of the root manifest, an agent whose model access rule throws', async () => {
    const flaky = 'openai/flaky' as AgentModelId;
    const broken = makeAgent('broken');
    const failure = new Error('directory down');

    broken.config.model = { default: flaky, options: [flaky] };

    const req = makeRequest({ agents: [broken, makeAgent('writer')] });

    req.frogbot.config.ai!.access = {
      ...req.frogbot.config.ai!.access,
      generate: ({ model }) => {
        if (model === flaky) throw failure;

        return true;
      },
    };

    expect((await listAgents({ req })).map(({ slug }) => slug)).toEqual(['writer']);
    expect(req.frogbot.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: failure, agent: 'broken' }),
      '[frogbot] Agent model access threw',
    );
  });

  it('opens the configured default agent', async () => {
    const req = makeRequest({
      agents: [makeAgent('writer'), makeAgent('coordinator', { mode: 'primary' })],
      chat: { defaultAgent: 'coordinator' },
    });

    await expect(getAgentManifest({ req })).resolves.toMatchObject({
      defaultAgent: 'coordinator',
    });
  });

  it('gives a person without access to the default the first agent they can use, saying nothing of it', async () => {
    const req = makeRequest({
      agents: [
        makeAgent('coordinator', { access: () => false }),
        makeAgent('helper', { mode: 'subagent' }),
        makeAgent('writer'),
      ],
      chat: { defaultAgent: 'coordinator' },
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest).toMatchObject({ defaultAgent: 'writer' });
    expect(JSON.stringify(manifest)).not.toContain('coordinator');
  });

  it('returns no default rather than a subagent or hidden agent when nothing else is listed', async () => {
    const req = makeRequest({
      agents: [makeAgent('helper', { mode: 'subagent' }), makeAgent('secret', { hidden: true })],
    });

    await expect(getAgentManifest({ req })).resolves.toMatchObject({
      defaultAgent: '',
      agents: [{ slug: 'secret', hidden: true }],
    });
  });

  it('sends pickers: false only when ai.chat turns the pickers off', async () => {
    const agents = [makeAgent('writer')];

    expect(await getAgentManifest({ req: makeRequest({ agents }) })).not.toHaveProperty('pickers');
    expect(
      await getAgentManifest({ req: makeRequest({ agents, chat: { pickers: true } }) }),
    ).not.toHaveProperty('pickers');
    expect(
      await getAgentManifest({ req: makeRequest({ agents, chat: { pickers: false } }) }),
    ).toMatchObject({ pickers: false });
  });

  it('keeps the access filter: a hidden agent the person may not use stays out too', async () => {
    const req = makeRequest({
      agents: [makeAgent('secret', { hidden: true, access: () => false }), makeAgent('writer')],
    });

    expect(await slugs(req)).toEqual(['writer']);
  });
});

describe('a direct chat turn to a subagent', () => {
  const handler = (path: string, method: string) => {
    const endpoint = buildAgentEndpoints().find(
      (candidate) => candidate.path === path && candidate.method === method,
    )!;

    return (req: FrogBotRequest) => routed(() => endpoint.handler(req));
  };

  it.each([
    ['/agents/:slug', 'post', { prompt: 'Hello' }],
    ['/agents/:slug/chats/:chatId/settle', 'post', { toolCallId: 'call-1', output: 'Blue' }],
    ['/agents/:slug/chats/:chatId/settle', 'post', { toolCallId: 'call-1', approved: true }],
    ['/agents/:slug/chats/:chatId/messages/:messageId', 'patch', { delivery: 'steer' }],
  ])('is refused with agent.subagent-only on %s %s', async (path, method, body) => {
    const helper = makeAgent('helper', { mode: 'subagent' });
    const response = await handler(
      path,
      method,
    )(makeRequest({ agents: [helper], body, slug: 'helper' }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'agent.subagent-only' });
    expect(helper.streamMessage).not.toHaveBeenCalled();
  });

  it('answers a person without access with agent.access-denied, not the mode', async () => {
    const helper = makeAgent('helper', { mode: 'subagent', access: () => false });
    const response = await handler(
      '/agents/:slug',
      'post',
    )(makeRequest({ agents: [helper], slug: 'helper' }));

    expect(await response.json()).toMatchObject({ code: 'agent.access-denied' });
  });
});

describe('a call from another agent', () => {
  it.each(['all', 'subagent', undefined] as const)('reaches an agent with mode %s', (mode) => {
    expect(() =>
      assertCallable({ agent: makeAgent('helper', mode ? { mode } : {}) }),
    ).not.toThrow();
  });

  it('refuses a primary agent with agent.primary-only', () => {
    expect(() => assertCallable({ agent: makeAgent('coordinator', { mode: 'primary' }) })).toThrow(
      expect.objectContaining({ code: 'agent.primary-only', status: 403 }),
    );
  });
});

describe('agent mode and ai.chat config', () => {
  const config = (agents: AgentConfig[], chat?: unknown): FrogBotConfig => ({
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [{ slug: 'users', auth: true, fields: [] }],
    ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5', chat } as never,
    agents,
  });

  const agent = (slug: string, extra: Partial<AgentConfig> = {}): AgentConfig => ({
    slug,
    instructions: 'Help',
    ...extra,
  });

  it('passes mode, hidden and ai.chat through sanitize', () => {
    const result = sanitize(
      config(
        [
          agent('coordinator', { mode: 'primary' }),
          agent('helper', { mode: 'subagent', hidden: true }),
        ],
        { defaultAgent: 'coordinator', pickers: false },
      ),
    );

    expect(result.agents?.map(({ slug, mode, hidden }) => ({ slug, mode, hidden }))).toEqual([
      { slug: 'coordinator', mode: 'primary', hidden: undefined },
      { slug: 'helper', mode: 'subagent', hidden: true },
    ]);
    expect(result.ai?.chat).toEqual({ defaultAgent: 'coordinator', pickers: false });
  });

  it.each([
    [
      [agent('a', { mode: 'boss' as never })],
      undefined,
      "Agent 'a' mode must be 'primary', 'subagent' or 'all'.",
    ],
    [[agent('a', { hidden: 'yes' as never })], undefined, "Agent 'a' hidden must be a boolean."],
    [[agent('a')], 'a', '`ai.chat` must be an object.'],
    [[agent('a')], { defaultAgent: '' }, '`ai.chat.defaultAgent` must be a non-empty agent slug.'],
    [[agent('a')], { pickers: 'no' }, '`ai.chat.pickers` must be a boolean.'],
    [
      [agent('a')],
      { defaultAgent: 'missing' },
      "`ai.chat.defaultAgent` 'missing' is not a configured agent. Configured agents: a.",
    ],
    [
      [agent('a', { mode: 'subagent' })],
      { defaultAgent: 'a' },
      "`ai.chat.defaultAgent` 'a' is mode 'subagent', so New chat can't open it.",
    ],
    [
      [agent('a', { hidden: true })],
      { defaultAgent: 'a' },
      "`ai.chat.defaultAgent` 'a' is hidden, so New chat can't open it.",
    ],
  ])('rejects %j with ai.chat %j', (agents, chat, message) => {
    expect(() => sanitize(config(agents, chat))).toThrow(`[frogbot] ${message}`);
  });

  it('rejects a defaultAgent when no agents are configured', () => {
    expect(() => sanitize(config([], { defaultAgent: 'a' }))).toThrow(
      "`ai.chat.defaultAgent` 'a' is not a configured agent. Configured agents: none.",
    );
  });
});
