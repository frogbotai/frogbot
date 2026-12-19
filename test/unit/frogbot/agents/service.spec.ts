import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  assertAgentAccess,
  assertAgentSelection,
  canUseAgent,
  getAgentAuthorizations,
  getAgentManifest,
  hasAgentAccess,
  listAgents,
} from '../../../../packages/frogbot/src/agents/service.js';
import type {
  AgentConfig,
  AgentInstance,
  AgentModelId,
} from '../../../../packages/frogbot/src/agents/types.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';
import { sanitize as sanitizeConfig } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';
import {
  definePiece,
  pieceInstanceTools,
} from '../../../../packages/frogbot/src/pieces/definePiece.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const OPENAI_TEST = 'openai/test' as AgentModelId;
const OPENAI_OTHER = 'openai/other' as AgentModelId;
const OPENAI_UNKNOWN = 'openai/unknown' as AgentModelId;
const SMART = 'smart' as AgentModelId;
const FAST = 'fast' as AgentModelId;
const LOCAL_THINKER = 'local/thinker' as AgentModelId;
const LOCAL_PLAIN = 'local/plain' as AgentModelId;
const LOCAL_WRITER = 'local/writer' as AgentModelId;
const LOCAL_EMBEDDING = 'local/embedding' as AgentModelId;
const MY_LOCAL_THINKER = 'my-local/thinker' as AgentModelId;
const MY_LOCAL_PLAIN = 'my-local/plain' as AgentModelId;
const MY_LOCAL_VIEWER = 'my-local/viewer' as AgentModelId;
const MY_LOCAL_BLANK = 'my-local/blank' as AgentModelId;
const BEDROCK_CLAUDE_3_HAIKU = 'bedrock/anthropic.claude-3-haiku-20240307-v1:0' as AgentModelId;

const config = {
  providers: {
    openai: true,
    'my-local': {
      type: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      models: [
        {
          id: 'thinker',
          mode: 'chat',
          name: 'Local Thinker',
          reasoningOptions: [{ type: 'effort', values: ['low', 'high'] }],
        },
        { id: 'plain', mode: 'chat' },
        {
          id: 'viewer',
          mode: 'chat',
          modalities: { input: ['text', 'image', 'pdf'], output: ['text'] },
        },
      ],
    },
  },
  routers: { smart: { model: 'openai/gpt-5.5' } },
  access: {},
} as unknown as SanitizedAIConfig;

function makeAgent({
  slug = 'support',
  model = OPENAI_TEST,
  access,
  options = [],
}: {
  slug?: string;
  model?: AgentModelId;
  access?: AgentInstance['config']['access'];
  options?: AgentInstance['config']['model']['options'];
} = {}): AgentInstance {
  return {
    slug,
    config: {
      slug,
      model: { default: model, options: [...new Set([model, ...options])] },
      instructions: 'Help',
      access,
      tools: [],
    },
    aiAgent: { tools: {} } as unknown as AgentInstance['aiAgent'],
    generate: vi.fn() as AgentInstance['generate'],
    stream: vi.fn() as AgentInstance['stream'],
    streamMessage: vi.fn() as AgentInstance['streamMessage'],
  };
}

function makeRequest({
  agents = {},
  ai = config,
  allowed,
  authorizations,
  user = { id: 'user-1' },
}: {
  agents?: Record<string, AgentInstance>;
  ai?: SanitizedAIConfig;
  allowed?: string[];
  authorizations?: ReturnType<typeof vi.fn>;
  user?: { id: string } | null;
}): FrogBotRequest {
  const access = allowed
    ? { generate: ({ model }: { model: string }) => allowed.includes(model) }
    : ai.access;

  return {
    user,
    frogbot: {
      agents,
      config: { ai: { ...ai, access } },
      connections: authorizations ? { authorizations } : undefined,
      logger: { error: vi.fn() },
    },
  } as unknown as FrogBotRequest;
}

const anonymous = makeRequest({ user: null });

async function sanitizeAgent(
  model: AgentConfig['model'],
  routers: SanitizedAIConfig['routers'] = {},
) {
  const sanitized = sanitizeConfig({
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [{ slug: 'users', auth: true, fields: [] }],
    ai: {
      providers: {
        local: {
          type: 'openai-compatible',
          baseUrl: 'http://localhost:11434/v1',
          models: [
            {
              id: 'thinker',
              mode: 'chat',
              reasoningOptions: [{ type: 'effort', values: ['low', 'high'] }],
            },
            { id: 'plain', mode: 'chat' },
            { id: 'writer', mode: 'chat' },
            { id: 'embedding', mode: 'embedding' },
          ],
        },
      },
      routers,
    },
    agents: [{ slug: 'support', instructions: 'Help', model }],
  });

  await sanitized._internal.payloadConfig;

  const agent = makeAgent();

  agent.config = sanitized.agents![0]!;

  return { agent, config: sanitized.ai! };
}

describe('agent service', () => {
  it.each([
    ['wildcard', { default: FAST, options: '*' }, [FAST, LOCAL_PLAIN, LOCAL_THINKER, LOCAL_WRITER]],
    [
      'array',
      { default: FAST, options: [LOCAL_THINKER, FAST, LOCAL_THINKER] },
      [FAST, LOCAL_THINKER],
    ],
  ] as const)(
    'preserves router and target manifest choices for sanitized %s options',
    async (_, model, expected) => {
      const { agent, config: ai } = await sanitizeAgent(model, {
        fast: { model: LOCAL_THINKER },
      });

      const req = makeRequest({ agents: { support: agent }, ai });

      const manifest = await getAgentManifest({ req });

      expect(manifest.agents[0].models).toEqual(expected);
      expect(manifest.agents[0].defaultModel).toBe(FAST);

      for (const id of expected) {
        await expect(
          assertAgentSelection({ agent, config: ai, selection: { model: id }, req }),
        ).resolves.toEqual({ model: id === FAST ? 'local/thinker' : id });
      }
    },
  );

  it('advertises selectable reasoning variants for a sanitized router and its target', async () => {
    const { agent, config: ai } = await sanitizeAgent(
      { default: FAST, options: '*' },
      { fast: { model: LOCAL_THINKER } },
    );

    const req = makeRequest({ agents: { support: agent }, ai });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].reasoning).toEqual({
      fast: [
        { key: 'low', label: 'Low' },
        { key: 'high', label: 'High' },
      ],
      'local/thinker': [
        { key: 'low', label: 'Low' },
        { key: 'high', label: 'High' },
      ],
    });

    for (const model of [FAST, LOCAL_THINKER]) {
      for (const { key } of manifest.agents[0].reasoning![model]!) {
        await expect(
          assertAgentSelection({ agent, config: ai, selection: { model, reasoning: key }, req }),
        ).resolves.toMatchObject({ model: LOCAL_THINKER, variant: { key } });
      }
    }
  });

  it('resolves a sanitized router default when no model is selected', async () => {
    const { agent, config: ai } = await sanitizeAgent(
      { default: FAST, options: [LOCAL_THINKER] },
      { fast: { model: LOCAL_THINKER } },
    );

    const req = makeRequest({ ai, user: null });

    await expect(assertAgentSelection({ agent, config: ai, selection: {}, req })).resolves.toEqual({
      model: LOCAL_THINKER,
    });
  });

  it('filters an expanded wildcard by the generate access function', async () => {
    const { agent, config: ai } = await sanitizeAgent({ default: LOCAL_THINKER, options: '*' });
    const req = makeRequest({
      agents: { support: agent },
      ai,
      allowed: [LOCAL_WRITER, LOCAL_PLAIN],
    });

    const manifest = await getAgentManifest({ req });
    const selection = await assertAgentSelection({ agent, config: ai, selection: {}, req });

    expect(agent.config.model.options).toEqual([LOCAL_THINKER, LOCAL_PLAIN, LOCAL_WRITER]);
    expect(manifest.agents[0].models).toEqual([LOCAL_PLAIN, LOCAL_WRITER]);
    expect(manifest.agents[0].defaultModel).toBe(LOCAL_PLAIN);
    expect(selection).toEqual({ model: LOCAL_PLAIN });
    await expect(
      assertAgentSelection({ agent, config: ai, selection: { model: LOCAL_THINKER }, req }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it.each([
    [
      'wildcard',
      { default: LOCAL_THINKER, options: '*' },
      [LOCAL_THINKER, LOCAL_PLAIN, LOCAL_WRITER],
    ],
    [
      'array',
      { default: LOCAL_THINKER, options: [LOCAL_PLAIN, LOCAL_THINKER, LOCAL_PLAIN] },
      [LOCAL_THINKER, LOCAL_PLAIN],
    ],
  ] as const)(
    'accepts exactly the manifest models for sanitized %s options',
    async (_, model, expected) => {
      const { agent, config: ai } = await sanitizeAgent(model);
      const req = makeRequest({ agents: { support: agent }, ai });
      const candidates: AgentModelId[] = [
        LOCAL_THINKER,
        LOCAL_PLAIN,
        LOCAL_WRITER,
        LOCAL_EMBEDDING,
        'openai/gpt-6-sol',
      ];

      const manifest = await getAgentManifest({ req });
      const offered = manifest.agents[0].models;
      const rejected = candidates.filter((candidate) => !offered.includes(candidate));

      expect(offered).toEqual(expected);
      expect(offered).toEqual(agent.config.model.options);

      for (const id of offered) {
        await expect(
          assertAgentSelection({ agent, config: ai, selection: { model: id }, req }),
        ).resolves.toEqual({ model: id });
      }

      for (const id of rejected) {
        await expect(
          assertAgentSelection({ agent, config: ai, selection: { model: id }, req }),
        ).rejects.toMatchObject({ status: 403 });
      }
    },
  );

  it('offers only a sanitized string model and rejects another configured chat model', async () => {
    const { agent, config: ai } = await sanitizeAgent(LOCAL_THINKER);
    const req = makeRequest({ agents: { support: agent }, ai });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].models).toEqual([LOCAL_THINKER]);
    expect(manifest.agents[0].defaultModel).toBe(LOCAL_THINKER);
    await expect(assertAgentSelection({ agent, config: ai, selection: {}, req })).resolves.toEqual({
      model: LOCAL_THINKER,
    });
    await expect(
      assertAgentSelection({ agent, config: ai, selection: { model: LOCAL_PLAIN }, req }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('lists only accessible agents, and logs and omits one whose access throws', async () => {
    const crash = new Error('broken');
    const req = makeRequest({
      agents: {
        support: makeAgent(),
        public: makeAgent({ slug: 'public', access: () => true }),
        broken: makeAgent({ slug: 'broken', access: () => Promise.reject(crash) }),
      },
    });

    await expect(listAgents({ req })).resolves.toEqual([{ slug: 'support' }, { slug: 'public' }]);
    expect((await getAgentManifest({ req })).agents.map(({ slug }) => slug)).toEqual([
      'support',
      'public',
    ]);
    expect(req.frogbot.logger.error).toHaveBeenCalledWith(
      { err: crash, agent: 'broken' },
      '[frogbot] Agent access threw',
    );
    await expect(
      assertAgentAccess({ req, agent: req.frogbot.agents.broken }),
    ).rejects.toMatchObject({
      status: 500,
      code: 'agent.access-error',
      message: "Access function for agent 'broken' threw. The server log has the error.",
      cause: crash,
    });
  });

  it('lists an agent page for each agent people can chat with, and none for the rest', async () => {
    const withConfig = (agent: AgentInstance, extra: Partial<AgentInstance['config']>) => ({
      ...agent,
      config: { ...agent.config, ...extra },
    });

    const req = makeRequest({
      agents: {
        support: withConfig(makeAgent(), {
          profile: { name: 'Support', description: 'Answers.', starters: ['Hi'] },
        }),
        primary: withConfig(makeAgent({ slug: 'primary' }), { mode: 'primary' }),
        helper: withConfig(makeAgent({ slug: 'helper' }), { mode: 'subagent' }),
        hidden: withConfig(makeAgent({ slug: 'hidden' }), { hidden: true }),
        off: withConfig(makeAgent({ slug: 'off' }), { admin: { page: false } }),
        denied: makeAgent({ slug: 'denied', access: () => false }),
        modelless: makeAgent({ slug: 'modelless', model: OPENAI_OTHER }),
      },
      allowed: [OPENAI_TEST],
    });

    await expect(listAgents({ req, pages: true })).resolves.toEqual([
      { slug: 'support', profile: { name: 'Support', description: 'Answers.', starters: ['Hi'] } },
      { slug: 'primary' },
    ]);
    expect((await listAgents({ req })).map(({ slug }) => slug)).toEqual([
      'support',
      'primary',
      'off',
    ]);
  });

  it.each([
    ['a null-prototype object', Object.create(null) as unknown],
    [
      'a revoked proxy',
      (() => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();

        return proxy;
      })() as unknown,
    ],
    [
      'a proxy whose get trap throws',
      new Proxy(
        {},
        {
          get() {
            throw new Error('trap');
          },
        },
      ) as unknown,
    ],
  ])('keeps the access-error code when access throws %s', async (_name, thrown) => {
    await expect(
      assertAgentAccess({
        req: makeRequest({}),
        agent: makeAgent({
          access: () => {
            throw thrown;
          },
        }),
      }),
    ).rejects.toMatchObject({
      status: 500,
      code: 'agent.access-error',
      message: "Access function for agent 'support' threw. The server log has the error.",
    });
  });

  it('answers 401 to an anonymous caller and 403 to a signed-in one', async () => {
    const support = makeAgent();

    await expect(
      assertAgentAccess({ req: makeRequest({ user: null }), agent: support }),
    ).rejects.toMatchObject({ status: 401, code: 'auth.unauthenticated' });
    await expect(
      assertAgentAccess({
        req: makeRequest({}),
        agent: makeAgent({ access: () => false }),
      }),
    ).rejects.toMatchObject({ status: 403, code: 'agent.access-denied' });
    await expect(
      hasAgentAccess({ req: makeRequest({ user: null }), agent: support }),
    ).resolves.toBe(false);
  });

  it('passes the agent instance to access functions', async () => {
    const access = vi.fn(({ agent }: { agent: AgentInstance }) => agent.slug === 'support');
    const support = makeAgent({ access });
    const req = makeRequest({ agents: { support } });

    await expect(assertAgentAccess({ req, agent: support })).resolves.toBeUndefined();
    expect(access).toHaveBeenCalledWith({ req, agent: support });
  });

  it('builds a permission-filtered agent manifest', async () => {
    const req = makeRequest({
      agents: {
        support: makeAgent({
          model: 'bedrock/us.amazon.nova-micro-v1:0',
          options: [OPENAI_OTHER, 'bedrock/us.amazon.nova-micro-v1:0'],
        }),
        denied: makeAgent({ slug: 'denied', access: () => false }),
      },
    });

    await expect(getAgentManifest({ req })).resolves.toEqual({
      defaultAgent: 'support',
      agents: [
        {
          slug: 'support',
          label: 'support',
          source: 'config',
          mode: 'all',
          defaultModel: 'bedrock/us.amazon.nova-micro-v1:0',
          models: ['bedrock/us.amazon.nova-micro-v1:0', OPENAI_OTHER],
          names: { 'bedrock/us.amazon.nova-micro-v1:0': 'Nova Micro (US)' },
          inputs: { 'bedrock/us.amazon.nova-micro-v1:0': ['text'] },
        },
      ],
    });
  });

  it('flags an agent whose tools or MCP servers may ask for approval', async () => {
    const tool = (approval?: false | 'ask') => ({
      slug: 'close',
      description: 'Close',
      inputSchema: {} as never,
      execute: vi.fn(),
      ...(approval === undefined ? {} : { approval }),
    });

    const plain = makeAgent({ slug: 'plain' });
    const off = makeAgent({ slug: 'off' });
    const asks = makeAgent({ slug: 'asks' });
    const mcp = makeAgent({ slug: 'mcp' });

    off.config.tools = [tool(false)];
    asks.config.tools = [tool('ask')];
    mcp.config.mcp = [{ name: 'crm', tools: { '*': { approval: 'ask' } } } as never];

    const manifest = await getAgentManifest({
      req: makeRequest({ agents: { plain, off, asks, mcp } }),
    });

    expect(manifest.agents.map(({ slug, approval }) => [slug, approval])).toEqual([
      ['plain', undefined],
      ['off', undefined],
      ['asks', true],
      ['mcp', true],
    ]);
  });

  it('advertises the configured name of a custom model', async () => {
    const req = makeRequest({
      agents: { support: makeAgent({ model: MY_LOCAL_THINKER, options: [MY_LOCAL_PLAIN] }) },
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].names).toEqual({ 'my-local/thinker': 'Local Thinker' });
  });

  it.each([BEDROCK_CLAUDE_3_HAIKU, MY_LOCAL_PLAIN, SMART])(
    'omits names when %s has no display name',
    async (model) => {
      const req = makeRequest({ agents: { support: makeAgent({ model }) } });

      const manifest = await getAgentManifest({ req });

      expect(manifest.agents[0]).not.toHaveProperty('names');
    },
  );

  it.each(['', '   '])('omits a blank configured custom model name %j', async (name) => {
    const ai = {
      ...config,
      providers: {
        'my-local': {
          type: 'openai-compatible',
          baseUrl: 'http://localhost:11434/v1',
          models: [{ id: 'blank', mode: 'chat', name }],
        },
      },
    } as unknown as SanitizedAIConfig;

    const req = makeRequest({ agents: { support: makeAgent({ model: MY_LOCAL_BLANK }) }, ai });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0]).not.toHaveProperty('names');
  });

  it('computes names only for models allowed for the user', async () => {
    const req = makeRequest({
      agents: {
        support: makeAgent({
          model: 'bedrock/us.amazon.nova-micro-v1:0',
          options: [MY_LOCAL_THINKER],
        }),
      },
      allowed: [MY_LOCAL_THINKER],
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].models).toEqual([MY_LOCAL_THINKER]);
    expect(manifest.agents[0].names).toEqual({ 'my-local/thinker': 'Local Thinker' });
  });

  it('filters manifest models in agent order rather than allowlist order', async () => {
    const req = makeRequest({
      agents: {
        support: makeAgent({ options: [OPENAI_OTHER, MY_LOCAL_PLAIN] }),
      },
      allowed: [MY_LOCAL_PLAIN, OPENAI_TEST],
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].models).toEqual([OPENAI_TEST, MY_LOCAL_PLAIN]);
    expect(manifest.agents[0].defaultModel).toBe(OPENAI_TEST);
  });

  it('falls back to the first allowed model when the default is blocked', async () => {
    const req = makeRequest({
      agents: {
        support: makeAgent({ options: [OPENAI_OTHER, MY_LOCAL_PLAIN] }),
      },
      allowed: [MY_LOCAL_PLAIN, OPENAI_OTHER],
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].defaultModel).toBe(OPENAI_OTHER);
  });

  it('omits agents with no allowed models', async () => {
    const req = makeRequest({ agents: { support: makeAgent() }, allowed: [] });

    await expect(getAgentManifest({ req })).resolves.toEqual({ defaultAgent: '', agents: [] });
  });

  it('hides a model whose access function throws', async () => {
    const generate = vi.fn(({ model }: { model: string }) => {
      if (model === OPENAI_TEST) throw Object.assign(new Error('blocked'), { status: 403 });

      return true;
    });

    const req = makeRequest({
      agents: { support: makeAgent({ options: [OPENAI_OTHER] }) },
      ai: { ...config, access: { ...config.access, generate } },
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].models).toEqual([OPENAI_OTHER]);
    expect(generate).toHaveBeenCalledWith({ req, model: OPENAI_TEST });
  });

  it('rethrows an access error without a status instead of hiding the model', async () => {
    const req = makeRequest({
      agents: { support: makeAgent({ options: [OPENAI_OTHER] }) },
      ai: {
        ...config,
        access: {
          ...config.access,
          generate: () => {
            throw new TypeError('bug');
          },
        },
      },
    });

    await expect(getAgentManifest({ req })).rejects.toThrow('bug');
  });

  it('drops reasoning for blocked models', async () => {
    const req = makeRequest({
      agents: { support: makeAgent({ options: [SMART, MY_LOCAL_THINKER] }) },
      allowed: [MY_LOCAL_THINKER],
    });

    const manifest = await getAgentManifest({ req });

    expect(Object.keys(manifest.agents[0].reasoning ?? {})).toEqual([MY_LOCAL_THINKER]);
  });

  it.each<[string, { user: { id: string } | null; allowed?: string[] }]>([
    ['a user without generate access', { user: { id: 'user-1' } }],
    ['no user, skipping the access function', { user: null, allowed: [] }],
  ])('preserves the unrestricted manifest for %s', async (_, options) => {
    const req = makeRequest({
      agents: { support: makeAgent({ options: [OPENAI_OTHER], access: () => true }) },
      ...options,
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0]).toEqual({
      slug: 'support',
      label: 'support',
      source: 'config',
      mode: 'all',
      defaultModel: OPENAI_TEST,
      models: [OPENAI_TEST, OPENAI_OTHER],
    });
  });

  it('accepts an offered model allowed for the user', async () => {
    const agent = makeAgent({ options: [OPENAI_OTHER] });
    const req = makeRequest({ allowed: [OPENAI_OTHER] });

    await expect(
      assertAgentSelection({ agent, config, selection: { model: OPENAI_OTHER }, req }),
    ).resolves.toEqual({ model: OPENAI_OTHER });
  });

  it('rejects an offered but user-blocked model before checking reasoning', async () => {
    const agent = makeAgent({ options: [MY_LOCAL_THINKER] });
    const req = makeRequest({ allowed: [OPENAI_TEST] });

    await expect(
      assertAgentSelection({
        agent,
        config,
        selection: { model: MY_LOCAL_THINKER, reasoning: 'invalid' },
        req,
      }),
    ).rejects.toMatchObject({
      message: "Model 'my-local/thinker' is not allowed for this user. Allowed: 'openai/test'",
      status: 403,
    });
  });

  it('keeps the agent error first for a model blocked by both checks', async () => {
    const agent = makeAgent();
    const req = makeRequest({ allowed: [] });

    await expect(
      assertAgentSelection({ agent, config, selection: { model: MY_LOCAL_THINKER }, req }),
    ).rejects.toMatchObject({
      message: "Model 'my-local/thinker' is not allowed for agent 'support'. Allowed: none",
      status: 403,
    });
  });

  it('resolves the user fallback and its reasoning when no model is named', async () => {
    const agent = makeAgent({ options: [MY_LOCAL_THINKER] });
    const req = makeRequest({ allowed: [MY_LOCAL_THINKER] });

    await expect(
      assertAgentSelection({ agent, config, selection: { reasoning: 'low' }, req }),
    ).resolves.toMatchObject({ model: MY_LOCAL_THINKER, variant: { key: 'low' } });
  });

  it('rejects an unnamed model when none are allowed for the user', async () => {
    const agent = makeAgent();
    const req = makeRequest({ allowed: [] });

    await expect(assertAgentSelection({ agent, config, selection: {}, req })).rejects.toMatchObject(
      { message: "No model on agent 'support' is allowed for this user.", status: 403 },
    );
  });

  it.each([
    [SMART, 'openai/gpt-5.5'],
    ['openai/gpt-5.5', SMART],
  ] as const)('does not unlock %s by allowlisting %s', async (model, allowed) => {
    const agent = makeAgent({ options: [SMART, 'openai/gpt-5.5'] });
    const req = makeRequest({ allowed: [allowed] });

    await expect(
      assertAgentSelection({ agent, config, selection: { model }, req }),
    ).rejects.toMatchObject({
      message: `Model '${model}' is not allowed for this user. Allowed: '${allowed}'`,
      status: 403,
    });
    await expect(
      assertAgentSelection({ agent, config, selection: { model: allowed }, req }),
    ).resolves.toEqual({ model: 'openai/gpt-5.5' });
  });

  it('discovers native tool origins through sanitized copies and deduplicates instances', async () => {
    const authorizations = vi.fn().mockResolvedValue([{ piece: 'google-sheets' }]);
    const agent = makeAgent();
    const piece = definePiece({
      slug: 'google-sheets',
      label: 'Sheets',
      actions: [
        { slug: 'read', description: 'read', input: z.object({}), run: () => Promise.resolve() },
        { slug: 'write', description: 'write', input: z.object({}), run: () => Promise.resolve() },
      ],
    })({ slug: 'work-sheets' });

    agent.config.tools = pieceInstanceTools(piece)!.map((tool) => ({ ...tool }));
    const req = makeRequest({ agents: { support: agent }, authorizations });

    await expect(getAgentAuthorizations({ req, agent })).resolves.toEqual([
      { piece: 'google-sheets' },
    ]);
    expect(authorizations).toHaveBeenCalledWith({
      req,
      pieces: [piece],
    });
  });

  it('advertises the reasoning options of routers and custom models, leaving out the rest', async () => {
    const req = makeRequest({
      agents: {
        support: makeAgent({ options: [SMART, MY_LOCAL_THINKER, MY_LOCAL_PLAIN] }),
      },
    });

    const manifest = await getAgentManifest({ req });

    expect(Object.keys(manifest.agents[0].reasoning ?? {})).toEqual([SMART, MY_LOCAL_THINKER]);
    expect(manifest.agents[0].reasoning?.[MY_LOCAL_THINKER]).toEqual([
      { key: 'low', label: 'Low' },
      { key: 'high', label: 'High' },
    ]);
    expect(manifest.agents[0].reasoning?.[SMART]).toEqual(
      expect.arrayContaining([{ key: 'high', label: 'High' }]),
    );
  });

  it('advertises input types only for models whose types are known', async () => {
    const req = makeRequest({
      agents: {
        support: makeAgent({
          model: 'openai/gpt-5.5',
          options: [SMART, MY_LOCAL_VIEWER, MY_LOCAL_PLAIN, OPENAI_UNKNOWN],
        }),
      },
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0].inputs).toEqual({
      'openai/gpt-5.5': ['text', 'image', 'pdf'],
      smart: ['text', 'image', 'pdf'],
      'my-local/viewer': ['text', 'image', 'pdf'],
    });
  });

  it('omits inputs when no offered model has known types', async () => {
    const req = makeRequest({
      agents: { support: makeAgent({ model: MY_LOCAL_PLAIN, options: [OPENAI_UNKNOWN] }) },
    });

    const manifest = await getAgentManifest({ req });

    expect(manifest.agents[0]).not.toHaveProperty('inputs');
  });

  it('resolves the agent default model without reasoning when nothing is selected', async () => {
    await expect(
      assertAgentSelection({ agent: makeAgent(), config, selection: {}, req: anonymous }),
    ).resolves.toEqual({ model: OPENAI_TEST });
  });

  it.each([OPENAI_TEST, OPENAI_OTHER] as const)('resolves the allowed model %s', async (model) => {
    const agent = makeAgent({ options: [OPENAI_OTHER] });

    await expect(
      assertAgentSelection({ agent, config, selection: { model }, req: anonymous }),
    ).resolves.toEqual({ model });
  });

  it('resolves a router to its model and the model reasoning variant', async () => {
    const agent = makeAgent({ options: [SMART, 'openai/gpt-5.5'] });

    const router = await assertAgentSelection({
      agent,
      config,
      selection: { model: SMART, reasoning: 'high' },
      req: anonymous,
    });

    const direct = await assertAgentSelection({
      agent,
      config,
      selection: { model: 'openai/gpt-5.5', reasoning: 'high' },
      req: anonymous,
    });

    expect(router).toEqual(direct);
    expect(router).toMatchObject({
      model: 'openai/gpt-5.5',
      variant: { key: 'high', providerOptions: { openai: { reasoningEffort: 'high' } } },
    });
  });

  it('sends a custom model variant under the camel-cased provider key', async () => {
    const agent = makeAgent({ options: [MY_LOCAL_THINKER] });

    await expect(
      assertAgentSelection({
        agent,
        config,
        selection: { model: MY_LOCAL_THINKER, reasoning: 'low' },
        req: anonymous,
      }),
    ).resolves.toEqual({
      model: MY_LOCAL_THINKER,
      variant: {
        key: 'low',
        label: 'Low',
        providerOptions: { myLocal: { reasoningEffort: 'low' } },
      },
    });
  });

  it('checks a reasoning option against the agent default model when no model is selected', async () => {
    const agent = makeAgent({ model: MY_LOCAL_THINKER, options: ['openai/gpt-5.5'] });

    await expect(
      assertAgentSelection({ agent, config, selection: { reasoning: 'medium' }, req: anonymous }),
    ).rejects.toMatchObject({
      message:
        "Reasoning option 'medium' is not available for model 'my-local/thinker'. Allowed: 'low', 'high'",
      status: 400,
    });
  });

  it('rejects a reasoning option for a model without reasoning options with 400', async () => {
    const agent = makeAgent({ options: [MY_LOCAL_PLAIN] });

    await expect(
      assertAgentSelection({
        agent,
        config,
        selection: { model: MY_LOCAL_PLAIN, reasoning: 'high' },
        req: anonymous,
      }),
    ).rejects.toMatchObject({
      message:
        "Reasoning option 'high' is not available for model 'my-local/plain'. It has no reasoning options",
      status: 400,
    });
  });

  it('rejects a model outside the agent options with 403 before checking reasoning', async () => {
    const agent = makeAgent({ options: [OPENAI_OTHER] });

    await expect(
      assertAgentSelection({
        agent,
        config,
        selection: { model: MY_LOCAL_THINKER, reasoning: 'high' },
        req: anonymous,
      }),
    ).rejects.toMatchObject({
      message:
        "Model 'my-local/thinker' is not allowed for agent 'support'. Allowed: 'openai/test', 'openai/other'",
      code: 'agent.model-not-allowed',
      status: 403,
    });
  });

  it('keeps the 403 and leaves out the allowed list when a model check throws while listing it', async () => {
    const agent = makeAgent({ options: [OPENAI_TEST, OPENAI_OTHER] });
    const bug = new TypeError('bug');
    const req = makeRequest({
      ai: {
        ...config,
        access: {
          ...config.access,
          generate: ({ model }: { model: string }) => {
            if (model === OPENAI_OTHER) throw bug;

            return true;
          },
        },
      },
    });

    await expect(
      assertAgentSelection({ agent, config, selection: { model: MY_LOCAL_THINKER }, req }),
    ).rejects.toMatchObject({
      message: "Model 'my-local/thinker' is not allowed for agent 'support'.",
      code: 'agent.model-not-allowed',
      status: 403,
    });
    expect(req.frogbot.logger.error).toHaveBeenCalledWith(
      { err: bug, agent: 'support' },
      expect.any(String),
    );
  });

  it('denies agent use by access before checking models', async () => {
    const agent = makeAgent({ access: () => false });
    const req = makeRequest({ agents: { support: agent }, allowed: [] });

    await expect(canUseAgent({ req, agent })).resolves.toEqual({
      allowed: false,
      denied: 'access',
    });
  });

  it('denies agent use when the user has no usable model', async () => {
    const agent = makeAgent();
    const req = makeRequest({ agents: { support: agent }, allowed: [OPENAI_OTHER] });

    await expect(canUseAgent({ req, agent })).resolves.toEqual({
      allowed: false,
      denied: 'models',
    });
  });

  it('allows agent use when only a fallback model is usable', async () => {
    const agent = makeAgent({ options: [OPENAI_OTHER] });
    const req = makeRequest({ agents: { support: agent }, allowed: [OPENAI_OTHER] });

    await expect(canUseAgent({ req, agent })).resolves.toEqual({ allowed: true });
  });
});

describe('model picker for a linked provider account', () => {
  const keyAuth = z.object({ apiKey: z.string() });
  const GPT_4O = 'openai/gpt-6-sol' as AgentModelId;
  const GPT_41 = 'openai/gpt-6.1-sol' as AgentModelId;
  const USAGE = 'https://chatgpt.com/settings/usage';

  function linkedRequest({
    models,
    linked = true,
    auth = { apiKey: 'sk-user' },
  }: {
    models: () => Promise<string[] | undefined>;
    linked?: boolean;
    auth?: { apiKey: string; plan?: true };
  }) {
    const listModels = vi.fn(models);
    const piece = definePiece({
      slug: 'openai',
      label: 'OpenAI',
      auth: keyAuth,
      client: ({ auth }: { auth: unknown }) => auth,
      provider: {
        name: 'openai',
        credential: () => ({}),
        models: listModels,
        notice: ({ auth }) =>
          (auth as { plan?: true }).plan
            ? { text: 'Using ChatGPT plan', link: { label: 'Manage usage', url: USAGE } }
            : undefined,
      },
      actions: [],
    })();

    const agent = makeAgent({ model: GPT_4O, options: [GPT_41, SMART, LOCAL_THINKER] });
    const ai = { ...config, linkedProviders: { openai: piece } } as SanitizedAIConfig;
    const req = makeRequest({ agents: { support: agent }, ai });
    const key = {};
    const resolvePieceCredential = vi.fn(() =>
      linked
        ? Promise.resolve({ auth, key })
        : Promise.reject(frogbotError('connection.not-linked', 'Not linked.')),
    );

    Object.assign(req.frogbot, { connections: { resolvePieceCredential } });

    return { req, listModels };
  }

  const models = async (req: FrogBotRequest) => (await getAgentManifest({ req })).agents[0];

  it("narrows the provider's options to the account's models and keeps other providers", async () => {
    const { req } = linkedRequest({
      models: () => Promise.resolve(['gpt-6.1-sol', 'gpt-5.5', 'tts-1']),
    });

    await expect(models(req)).resolves.toMatchObject({
      models: [GPT_41, SMART, LOCAL_THINKER],
      defaultModel: GPT_41,
    });
  });

  it('lists the models once within 15 minutes', async () => {
    const { req, listModels } = linkedRequest({ models: () => Promise.resolve(['gpt-6-sol']) });

    await models(req);
    await models(req);

    expect(listModels).toHaveBeenCalledOnce();
  });

  it('shows the full list when listing fails or the user has no linked account', async () => {
    const failing = linkedRequest({ models: () => Promise.reject(new Error('offline')) });
    const unlinked = linkedRequest({ models: () => Promise.resolve([]), linked: false });

    for (const { req } of [failing, unlinked]) {
      await expect(models(req)).resolves.toMatchObject({
        models: [GPT_4O, GPT_41, SMART, LOCAL_THINKER],
        defaultModel: GPT_4O,
      });
    }

    expect(unlinked.listModels).not.toHaveBeenCalled();
  });

  it("shows the provider's notice to a plan user only", async () => {
    const plan = linkedRequest({
      models: () => Promise.resolve(['gpt-6-sol']),
      auth: { apiKey: 'plan-token', plan: true },
    });

    const keyed = linkedRequest({ models: () => Promise.resolve(['gpt-6-sol']) });
    const unlinked = linkedRequest({ models: () => Promise.resolve([]), linked: false });

    await expect(models(plan.req)).resolves.toMatchObject({
      notices: {
        openai: { text: 'Using ChatGPT plan', link: { label: 'Manage usage', url: USAGE } },
      },
    });

    for (const { req } of [keyed, unlinked]) {
      expect(await models(req)).not.toHaveProperty('notices');
    }
  });

  it('shows the full list for an account that may not list its models', async () => {
    const { req, listModels } = linkedRequest({ models: () => Promise.resolve(undefined) });

    await expect(models(req)).resolves.toMatchObject({
      models: [GPT_4O, GPT_41, SMART, LOCAL_THINKER],
    });

    await models(req);

    expect(listModels).toHaveBeenCalledOnce();
  });
});
