import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { rolesPlugin } from '@frogbotai/plugin-roles';
import type { FrogBotConfig, OnInit, Plugin, Tool, ToolCtx } from 'frogbot';
import { definePiece } from 'frogbot/pieces';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildConfig } from '../../../packages/frogbot/src/config/build.js';
import { NOT_APPROVABLE } from '../../../packages/frogbot/src/tools/approval.js';
import { question } from '../../../packages/frogbot/src/tools/question.js';
import { createMathHelper } from '../../../packages/pieces/piece-math-helper/src/index.js';
import { mcpPlugin } from '../../../packages/plugins/plugin-mcp/src/index.js';
import { toPayloadTools } from '../../../packages/plugins/plugin-mcp/src/tools.js';

type BuildConfigInput = Parameters<typeof buildConfig>[0];

function frogbotConfig(fields: Partial<FrogBotConfig>): FrogBotConfig {
  return fields as FrogBotConfig;
}

const baseConfig = frogbotConfig({
  collections: [{ slug: 'users', auth: true, fields: [] }],
});

const authenticatedConfig = () => {
  const apiKeys = apiKeysPlugin();

  return apiKeys({ ...baseConfig, plugins: [apiKeys] });
};

const mcpSlugs = (plugins: { slug?: string }[] | undefined) =>
  (plugins ?? []).flatMap(({ slug }) => (slug === '@payloadcms/plugin-mcp' ? [slug] : []));

describe('MCP plugin', () => {
  it('starts without the API keys plugin and warns once, after the app’s own onInit', async () => {
    const own: OnInit = vi.fn();
    const result = await mcpPlugin()({ ...baseConfig, onInit: own });
    const hooks = [result.onInit].flat() as OnInit[];
    const warn = vi.fn();

    expect(mcpSlugs(result._payloadPlugins)).toEqual(['@payloadcms/plugin-mcp']);
    expect(hooks[0]).toBe(own);

    for (const hook of hooks) await hook({ logger: { warn } } as never);

    expect(warn.mock.calls).toEqual([
      [
        "[plugin-mcp] apiKeysPlugin() is not in plugins, so MCP clients can sign in only through your app's own auth strategies.",
      ],
    ]);

    expect((await mcpPlugin()(await authenticatedConfig())).onInit).toBeUndefined();
  });

  it('does not take an unrelated strategy with the same name for the API key one', async () => {
    const result = await mcpPlugin()({
      ...baseConfig,
      collections: [
        {
          slug: 'users',
          auth: {
            strategies: [{ name: 'api-key', authenticate: () => ({ user: null }) }],
          },
          fields: [],
        },
      ],
    });

    expect(result.onInit).toHaveLength(1);
  });

  it("hands Payload's MCP plugin to Payload's build", async () => {
    const result = await mcpPlugin({ collections: { posts: { description: 'Posts' } } })(
      await authenticatedConfig(),
    );

    expect(mcpSlugs(result._payloadPlugins)).toEqual(['@payloadcms/plugin-mcp']);
    expect(result.endpoints ?? []).toEqual([]);
  });

  it.each([
    ['before', (keys: Plugin, mcp: Plugin) => [mcp, keys]],
    ['after', (keys: Plugin, mcp: Plugin) => [keys, mcp]],
  ])('registers MCP when listed %s the API keys plugin', async (_name, list) => {
    const config = await buildConfig({
      secret: 'test-secret',
      db: { defaultIDType: 'number' } as never,
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
      ],
      plugins: [rolesPlugin(), ...list(apiKeysPlugin(), mcpPlugin())],
    } as BuildConfigInput);

    const payloadConfig = await config._internal.payloadConfig;

    expect(
      payloadConfig.endpoints?.filter(({ path }) => path === '/mcp').map(({ method }) => method),
    ).toEqual(['post', 'get']);
    expect(mcpSlugs(payloadConfig.plugins)).toEqual(['@payloadcms/plugin-mcp']);
  });

  it('serves the authorize view from its own package, so an app needs no other dependency', async () => {
    const config = await buildConfig({
      secret: 'test-secret',
      db: { defaultIDType: 'number' } as never,
      collections: [{ slug: 'users', auth: true, fields: [] }],
      plugins: [apiKeysPlugin(), mcpPlugin()],
    } as BuildConfigInput);

    const { views } = (await config._internal.payloadConfig).admin?.components ?? {};

    expect(views?.mcpAuthorize?.Component).toBe('@frogbotai/plugin-mcp/rsc#MCPAuthorizeView');
  });
});

const echo: Tool<z.ZodObject<{ text: z.ZodString }>> = {
  slug: 'echo',
  description: 'Echo the input.',
  inputSchema: z.object({ text: z.string() }),
  execute: vi.fn((input: { text: string }) => input.text),
};

function returning(slug: string, value: unknown): Tool {
  return { slug, description: `Return ${slug}.`, inputSchema: z.object({}), execute: () => value };
}

function call(tool: { handler: (args: never) => unknown }, input: unknown = {}) {
  const frogbot = { config: {} };
  const req = { payload: {}, frogbot };
  const controller = new AbortController();
  const serverContext = { mcpReq: { signal: controller.signal } };
  const result = tool.handler({ input, req, serverContext } as never);

  return { frogbot, req, controller, result: Promise.resolve(result) };
}

describe('MCP plugin tools', () => {
  it("passes each tool's slug, description and input schema to Payload", async () => {
    const result = await mcpPlugin({ tools: [echo] })(await authenticatedConfig());
    const options = result._payloadPlugins?.find(
      ({ slug }) => slug === '@payloadcms/plugin-mcp',
    )?.options;

    expect(options?.tools).toEqual({
      echo: {
        description: 'Echo the input.',
        input: echo.inputSchema,
        handler: expect.any(Function),
      },
    });
  });

  it('runs execute with the request and an mcp agent', async () => {
    const { echo: tool } = toPayloadTools([echo]);
    const { req, result } = call(tool, { text: 'hi' });

    await expect(result).resolves.toEqual({ content: [{ type: 'text', text: 'hi' }] });
    expect(echo.execute).toHaveBeenCalledWith(
      { text: 'hi' },
      {
        req,
        agent: { slug: 'mcp', runId: expect.any(String) },
        overrideAccess: false,
        abortSignal: expect.any(AbortSignal),
      },
    );
    expect(vi.mocked(echo.execute).mock.calls[0]?.[1].agent).not.toHaveProperty('chatId');
  });

  it("passes the MCP request's signal, so a cancelled call aborts the tool", async () => {
    const execute = vi.fn((_input: unknown, ctx: ToolCtx) => ctx.abortSignal?.aborted);
    const { cancel } = toPayloadTools([{ ...returning('cancel', null), execute }]);
    const { controller, result } = call(cancel);

    await result;
    controller.abort();

    expect(execute.mock.calls[0]?.[1].abortSignal?.aborted).toBe(true);
  });

  it('gives each call its own run id', async () => {
    const execute = vi.fn((_input: unknown, ctx: ToolCtx) => ctx.agent.runId);
    const { run } = toPayloadTools([{ ...returning('run', null), execute }]);

    await call(run).result;
    await call(run).result;

    expect(execute.mock.calls[0]?.[1].agent.runId).not.toBe(execute.mock.calls[1]?.[1].agent.runId);
  });

  it('maps objects, arrays and nothing to JSON text, and objects also to structured content', async () => {
    const tools = toPayloadTools([
      returning('object', { id: 1, tags: ['a'] }),
      returning('array', [1, 2]),
      returning('nothing', undefined),
    ]);

    await expect(call(tools.object).result).resolves.toEqual({
      content: [{ type: 'text', text: '{"id":1,"tags":["a"]}' }],
      structuredContent: { id: 1, tags: ['a'] },
    });
    await expect(call(tools.array).result).resolves.toEqual({
      content: [{ type: 'text', text: '[1,2]' }],
    });
    await expect(call(tools.nothing).result).resolves.toEqual({
      content: [{ type: 'text', text: 'null' }],
    });
  });

  it('sends structured content only when the JSON text is an object', async () => {
    const tools = toPayloadTools([
      returning('date', new Date('2026-10-26T00:00:00.000Z')),
      returning('custom', { toJSON: () => ({ id: 7 }) }),
      returning('fn', () => 1),
    ]);

    await expect(call(tools.date).result).resolves.toEqual({
      content: [{ type: 'text', text: '"2026-10-26T00:00:00.000Z"' }],
    });
    await expect(call(tools.custom).result).resolves.toEqual({
      content: [{ type: 'text', text: '{"id":7}' }],
      structuredContent: { id: 7 },
    });
    await expect(call(tools.fn).result).resolves.toEqual({
      content: [{ type: 'text', text: 'null' }],
    });
  });

  it('returns a thrown error as an MCP error result', async () => {
    const { fails } = toPayloadTools([
      {
        ...returning('fails', null),
        execute: () => Promise.reject(new Error('No ticket 42.')),
      },
    ]);

    await expect(call(fails).result).resolves.toEqual({
      content: [{ type: 'text', text: 'internal: No ticket 42.' }],
      isError: true,
    });
  });

  it('denies a tool that needs approval, since nobody can approve over MCP', async () => {
    const execute = vi.fn(() => 'sent');
    const { ask, required, open } = toPayloadTools([
      { ...returning('ask', null), execute, approval: 'ask' },
      { ...returning('required', null), execute, approval: 'required' },
      { ...returning('open', 'ran'), approval: () => false },
    ]);

    for (const tool of [ask, required]) {
      await expect(call(tool).result).resolves.toEqual({
        content: [{ type: 'text', text: NOT_APPROVABLE }],
        isError: true,
      });
    }

    await expect(call(open).result).resolves.toEqual({ content: [{ type: 'text', text: 'ran' }] });
    expect(execute).not.toHaveBeenCalled();
  });

  it("gives Payload the tool's access rule only when it has one", async () => {
    const access = vi.fn(() => false);
    const { guarded, open } = toPayloadTools([
      { ...returning('guarded', null), access },
      returning('open', null),
    ]);

    expect(open).not.toHaveProperty('access');

    const req = { payload: {}, frogbot: { config: {} } };

    await expect(guarded.access?.({ req } as never)).resolves.toBe(false);
    expect(access).toHaveBeenCalledExactlyOnceWith({
      req,
      agent: { slug: 'mcp', runId: expect.any(String) },
      tool: { slug: 'guarded' },
    });
  });

  it('expands a piece instance into one tool per action', () => {
    const math = createMathHelper();

    expect(Object.keys(toPayloadTools([math]))).toEqual([
      'mathHelper_addNumbers',
      'mathHelper_subtractNumbers',
      'mathHelper_multiplyNumbers',
      'mathHelper_divideNumbers',
      'mathHelper_getRemainder',
      'mathHelper_generateRandomNumber',
    ]);
    expect(Object.keys(toPayloadTools([math.addNumbers]))).toEqual(['mathHelper_addNumbers']);
  });

  describe('annotations', () => {
    const createInvoices = definePiece({
      slug: 'invoices',
      label: 'Invoices',
      admin: { description: 'Invoices', group: 'Test' },
      actions: [
        {
          slug: 'remove',
          description: 'Delete an invoice.',
          input: z.object({ id: z.string() }),
          idempotent: true,
          annotations: { destructiveHint: true },
          run: () => Promise.resolve({ ok: true }),
        },
        {
          slug: 'lookup',
          description: 'Look up an invoice.',
          input: z.object({ id: z.string() }),
          idempotent: true,
          annotations: { readOnlyHint: true, idempotentHint: false },
          run: () => Promise.resolve({ ok: true }),
        },
        {
          slug: 'count',
          description: 'Count invoices.',
          input: z.object({}),
          run: () => Promise.resolve({ ok: true }),
        },
      ],
    });

    it("sends a tool's annotations unchanged, and no key for a tool without them", () => {
      const tools = toPayloadTools([
        { ...echo, annotations: { title: 'Echo', readOnlyHint: true } },
        returning('plain', null),
      ]);

      expect(tools.echo?.annotations).toEqual({ title: 'Echo', readOnlyHint: true });
      expect(tools.plain).not.toHaveProperty('annotations');
    });

    it("gives a piece action its definition's annotations, with idempotent as idempotentHint", () => {
      const invoices = createInvoices();
      const fromInstance = toPayloadTools([invoices]);
      const fromAction = toPayloadTools([invoices.remove]);

      expect(fromInstance.invoices_remove?.annotations).toEqual({
        destructiveHint: true,
        idempotentHint: true,
      });
      expect(fromInstance.invoices_lookup?.annotations).toEqual({
        readOnlyHint: true,
        idempotentHint: false,
      });
      expect(fromInstance.invoices_count).not.toHaveProperty('annotations');
      expect(fromAction.invoices_remove?.annotations).toEqual(
        fromInstance.invoices_remove?.annotations,
      );
    });

    it('fills idempotentHint from idempotent when annotations leaves it undefined', () => {
      const piece = definePiece({
        slug: 'undefinedHints',
        label: 'Undefined hints',
        admin: { description: 'Undefined hints', group: 'Test' },
        actions: [
          {
            slug: 'lookup',
            description: 'Look something up.',
            input: z.object({}),
            idempotent: true,
            annotations: { idempotentHint: undefined, readOnlyHint: true, title: undefined },
            run: () => Promise.resolve(1),
          },
        ],
      })();

      expect(toPayloadTools([piece]).undefinedHints_lookup?.annotations).toStrictEqual({
        idempotentHint: true,
        readOnlyHint: true,
      });
    });

    it("replaces a piece action's annotations with a spread", () => {
      const invoices = createInvoices();
      const tools = toPayloadTools([
        invoices,
        { ...invoices.remove, annotations: { openWorldHint: false } },
      ]);

      expect(tools.invoices_remove?.annotations).toEqual({ openWorldHint: false });
    });
  });

  it.each([
    'app.example.com/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource',
    'ftp://app.example.com/meta',
    'javascript:alert(1)',
  ])('rejects resourceMetadataURL %s', (resourceMetadataURL) => {
    expect(() => mcpPlugin({ resourceMetadataURL })).toThrow(
      '[plugin-mcp] resourceMetadataURL must be an absolute http(s) URL',
    );
  });

  it('rejects a resourceMetadataURL that would break the quoted WWW-Authenticate value', () => {
    expect(() =>
      mcpPlugin({
        resourceMetadataURL: 'https://app"example.com/.well-known/oauth-protected-resource',
      }),
    ).toThrow('[plugin-mcp] resourceMetadataURL must not contain " or \\');
  });

  it('accepts an absolute http(s) resourceMetadataURL', async () => {
    const result = await mcpPlugin({
      resourceMetadataURL: 'https://app.example.com/.well-known/oauth-protected-resource',
    })(await authenticatedConfig());

    expect(mcpSlugs(result._payloadPlugins)).toEqual(['@payloadcms/plugin-mcp']);
  });

  it('accepts a union of object input schemas', () => {
    const inputSchema = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('a') }),
      z.object({ kind: z.literal('b') }),
    ]);

    expect(Object.keys(toPayloadTools([{ ...returning('pick', null), inputSchema }]))).toEqual([
      'pick',
    ]);
  });

  it.each([
    {
      name: 'a client tool',
      tools: [question],
      message: "[plugin-mcp] Tool 'question' is a client tool, which can't run over MCP.",
    },
    {
      name: 'getConfigInfo',
      tools: [returning('getConfigInfo', null)],
      message: "[plugin-mcp] Tool 'getConfigInfo' has the name of a built-in MCP tool.",
    },
    {
      name: 'findDocuments',
      tools: [returning('findDocuments', null)],
      message: "[plugin-mcp] Tool 'findDocuments' has the name of a built-in MCP tool.",
    },
    {
      name: 'a duplicate slug',
      tools: [echo, echo],
      message: "[plugin-mcp] Duplicate tool slug 'echo' in mcpPlugin tools.",
    },
    {
      name: 'an input schema JSON Schema cannot describe',
      tools: [{ ...returning('schedule', null), inputSchema: z.object({ when: z.date() }) }],
      message:
        "[plugin-mcp] Tool 'schedule' has an input schema MCP can't describe as JSON Schema: Date cannot be represented in JSON Schema",
    },
    {
      name: 'a non-object input schema',
      tools: [{ ...returning('shout', null), inputSchema: z.string() }],
      message: "[plugin-mcp] Tool 'shout' needs an object input schema, like z.object({...}).",
    },
  ])('refuses $name when the plugin is created', ({ tools, message }) => {
    expect(() => mcpPlugin({ tools })).toThrow(message);
  });
});
