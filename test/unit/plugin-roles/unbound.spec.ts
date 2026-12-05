import {
  type AgentConfig,
  buildConfig,
  type FrogBotConfig,
  type FrogBotRequest,
  type Plugin,
} from 'frogbot';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { canUseTool } from '../../../packages/frogbot/src/tools/access.js';
import { toPayloadTools } from '../../../packages/plugins/plugin-mcp/src/tools.js';
import { allow, rolesPlugin } from '../../../packages/plugins/plugin-roles/src/index.js';

const ai = {
  providers: {
    test: {
      type: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:3988/v1',
      apiKey: 'test-key',
      models: [{ id: 'test-model', mode: 'chat' }],
    },
  },
  defaultModel: 'test/test-model',
} as never;

const logger = { warn: vi.fn(), error: vi.fn() };
const runAgent = { slug: 'helper', runId: 'r1' };

function base(extra: Partial<FrogBotConfig> = {}): FrogBotConfig {
  return {
    secret: 'test',
    db: {} as never,
    collections: [{ slug: 'users', auth: true, fields: [] }],
    ai,
    ...extra,
  };
}

function refund() {
  return {
    slug: 'refundOrder',
    description: 'Refund.',
    inputSchema: z.object({}),
    access: allow('finance'),
    execute: () => 'ok',
  };
}

function requestFor(config: unknown, roles: string[]): FrogBotRequest {
  return {
    user: { id: 'f', collection: 'users', roles },
    frogbot: { config, logger, agents: {} },
    payload: {},
  } as unknown as FrogBotRequest;
}

function agentNamed(agents: readonly AgentConfig[] | undefined, slug: string): AgentConfig {
  const agent = agents?.find((entry) => entry.slug === slug);
  if (!agent) throw new Error(`no agent '${slug}'`);

  return agent;
}

function toolNamed(agent: AgentConfig, slug: string) {
  const tool = agent.tools?.find((entry) => 'slug' in entry && entry.slug === slug);
  if (!tool) throw new Error(`no tool '${slug}'`);

  return tool as never;
}

function late(access: unknown): Plugin {
  return Object.assign(
    (config: FrogBotConfig) => ({
      ...config,
      agents: [
        ...(config.agents ?? []),
        { slug: 'late', instructions: 'Late.', access, tools: [refund()] as never },
      ],
    }),
    { order: 200 },
  ) as Plugin;
}

describe('allow() that plugin-roles never bound', () => {
  it('admits a finance user to a root tool over MCP as in chat', async () => {
    const tool = refund();
    const mcpTools = toPayloadTools([tool as never]);
    const config = await buildConfig(
      base({
        tools: [tool] as never,
        agents: [{ slug: 'helper', instructions: 'Helper.' }],
        plugins: [rolesPlugin({ roles: ['finance'] })],
      }),
    );

    const inherited = toolNamed(agentNamed(config.agents, 'helper'), 'refundOrder');

    expect(
      await canUseTool({
        tool: inherited,
        req: requestFor(config, ['finance']),
        agent: runAgent,
        logger,
      }),
    ).toBe(true);
    expect(
      await mcpTools.refundOrder.access!({ req: requestFor(config, ['finance']) } as never),
    ).toBe(true);
    expect(
      await mcpTools.refundOrder.access!({ req: requestFor(config, ['member']) } as never),
    ).toBe(false);
  });

  it('admits role holders to an agent and its tools added by a later plugin', async () => {
    const config = await buildConfig(
      base({ plugins: [rolesPlugin({ roles: ['finance'] }), late(allow('finance'))] }),
    );

    const agent = agentNamed(config.agents, 'late');
    const finance = requestFor(config, ['finance']);
    const member = requestFor(config, ['member']);

    expect(await agent.access!({ req: finance, agent: {} } as never)).toBe(true);
    expect(await agent.access!({ req: member, agent: {} } as never)).toBe(false);
    expect(
      await canUseTool({
        tool: toolNamed(agent, 'refundOrder'),
        req: finance,
        agent: runAgent,
        logger,
      }),
    ).toBe(true);
    expect(
      await canUseTool({
        tool: toolNamed(agent, 'refundOrder'),
        req: member,
        agent: runAgent,
        logger,
      }),
    ).toBe(false);
  });

  it('refuses an unlisted role on an agent added by a later plugin when it first runs', async () => {
    const config = await buildConfig(
      base({ plugins: [rolesPlugin({ roles: ['finance'] }), late(allow('financ'))] }),
    );

    const agent = agentNamed(config.agents, 'late');

    await expect(
      agent.access!({ req: requestFor(config, ['finance']), agent: {} } as never),
    ).rejects.toThrow("Role 'financ' is not listed");
  });

  it('does not let anyone in when a function clause returns a Where on a later agent', async () => {
    const config = await buildConfig(
      base({
        plugins: [
          rolesPlugin({ roles: ['admin'] }),
          late(allow('admin', () => ({ owner: { equals: 'x' } }))),
        ],
      }),
    );

    const agent = agentNamed(config.agents, 'late');

    expect(await agent.access!({ req: requestFor(config, []), agent: {} } as never)).toBe(false);
  });
});

describe('allow() in boolean-only slots that plugin-roles never bound', () => {
  it('does not grant AI access or a client tool when a function clause returns a Where', async () => {
    const config = await buildConfig(base({ plugins: [rolesPlugin({ roles: ['admin'] })] }));
    const access = allow('admin', () => ({ owner: { equals: 'x' } }));
    const req = requestFor(config, []);

    expect(await access({ req, model: 'test/test-model' } as never)).toBe(false);
    expect(await access({ req, call: {} } as never)).toBe(false);
    expect(await access({ req, siblingData: {} } as never)).toBe(false);
    expect(await access({ req } as never)).toEqual({ owner: { equals: 'x' } });
  });
});

describe('allow() bound on agents', () => {
  it('does not let anyone in when a function clause returns a Where', async () => {
    const access = allow('admin', () => ({ owner: { equals: 'x' } }));
    const config = await buildConfig(
      base({
        agents: [{ slug: 'ops', instructions: 'Ops.', access: access as never }],
        plugins: [rolesPlugin({ roles: ['admin'] })],
      }),
    );

    const agent = agentNamed(config.agents, 'ops');

    expect(await agent.access!({ req: requestFor(config, []), agent: {} } as never)).toBe(false);
    expect(await agent.access!({ req: requestFor(config, ['admin']), agent: {} } as never)).toBe(
      true,
    );
  });
});

describe('allow() on a collection that plugin-roles never bound', () => {
  it('denies create on an ownership clause it cannot stamp', async () => {
    const create = allow({ role: 'finance', own: 'owner' });
    const notes: Plugin = Object.assign(
      (config: FrogBotConfig) => ({
        ...config,
        collections: [
          ...config.collections,
          {
            slug: 'notes',
            fields: [{ name: 'owner', type: 'relationship' as const, relationTo: 'users' }],
            access: { create },
          },
        ],
      }),
      { order: 200 },
    );

    const config = await buildConfig(
      base({ plugins: [rolesPlugin({ roles: ['finance'] }), notes] }),
    );

    expect(
      await create({
        req: requestFor(config, ['finance']),
        data: { owner: 'someone-else' },
      } as never),
    ).toBe(false);
  });
});
