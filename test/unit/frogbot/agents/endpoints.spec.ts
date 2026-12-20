import type { UIMessage, UIMessageChunk } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { AgentInstance, AgentModelId } from '../../../../packages/frogbot/src/agents/types.js';
import { assertStoredSelection } from '../../../../packages/frogbot/src/chat/turn/selection.js';
import type * as StreamTurnModule from '../../../../packages/frogbot/src/chat/turn/streamTurn.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';
import {
  bindMCPConnections,
  type MCPConnections,
} from '../../../../packages/frogbot/src/mcp/connections.js';
import { mcpServer } from '../../../../packages/frogbot/src/mcp/server.js';
import {
  definePiece,
  pieceInstanceTools,
} from '../../../../packages/frogbot/src/pieces/definePiece.js';
import { question } from '../../../../packages/frogbot/src/tools/question.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import { routed } from '../../../__helpers/shared/routed.js';

const { listPendingCalls, releaseTurn, resolveChatContext, streamTurn } = vi.hoisted(() => ({
  listPendingCalls: vi.fn(),
  releaseTurn: vi.fn(),
  resolveChatContext: vi.fn(),
  streamTurn: vi.fn(),
}));

vi.mock('../../../../packages/frogbot/src/chat/chatContext.js', () => ({ resolveChatContext }));

vi.mock('../../../../packages/frogbot/src/chat/turn/state.js', () => ({ releaseTurn }));

vi.mock('../../../../packages/frogbot/src/chat/turn/settle.js', () => ({ listPendingCalls }));

vi.mock('../../../../packages/frogbot/src/chat/turn/streamTurn.js', async (importOriginal) => ({
  ...(await importOriginal<typeof StreamTurnModule>()),
  streamTurn,
}));

const { buildAgentEndpoints } =
  await import('../../../../packages/frogbot/src/agents/endpoints.js');

const OPENAI_TEST = 'openai/test' as AgentModelId;
const OPENAI_OTHER = 'openai/other' as AgentModelId;
const LOCAL_THINKER = 'local/thinker' as AgentModelId;
const LOCAL_DEEP = 'local/deep' as AgentModelId;
const LOCAL_PLAIN = 'local/plain' as AgentModelId;

const claim = { chatId: 'chat-1', attempt: 'attempt-1' };

const ai = {
  providers: {
    openai: true,
    local: {
      type: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      models: [
        {
          id: 'thinker',
          mode: 'chat',
          reasoningOptions: [{ type: 'effort', values: ['low', 'high'] }],
        },
        {
          id: 'deep',
          mode: 'chat',
          reasoningOptions: [{ type: 'effort', values: ['max'] }],
        },
        { id: 'plain', mode: 'chat' },
      ],
    },
  },
  routers: {},
  access: {},
};

const history: UIMessage[] = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }];

const pendingCall = {
  toolCallId: 'call-1',
  toolName: 'question',
  input: { questions: [] },
  messageId: 'assistant-1',
  chatId: 'chat-1',
  agentSlug: 'support',
  createdAt: '2026-09-24T00:00:00.000Z',
};

function makeAgent(): AgentInstance {
  return {
    slug: 'support',
    config: {
      slug: 'support',
      model: { default: OPENAI_TEST, options: [OPENAI_TEST] },
      instructions: 'Help',
    },
    aiAgent: { tools: {} } as unknown as AgentInstance['aiAgent'],
    generate: vi.fn() as AgentInstance['generate'],
    stream: vi.fn() as AgentInstance['stream'],
    streamMessage: vi.fn() as AgentInstance['streamMessage'],
  };
}

function fakeCatalog(agent: AgentInstance, catalog: Record<string, string[]>) {
  const connections = {
    get: (_agent: string, server: { name: string }) =>
      Promise.resolve({
        listTools: () =>
          Promise.resolve({ tools: (catalog[server.name] ?? []).map((name) => ({ name })) }),
        toolsFromDefinitions: ({ tools }: { tools: { name: string }[] }) =>
          Object.fromEntries(tools.map(({ name }) => [name, { execute: () => 'ok' }])),
      }),
    warnOnce: () => {},
    discard: () => Promise.resolve(),
  };

  bindMCPConnections(agent, connections as unknown as MCPConnections);
}

async function composerTools(agent: AgentInstance) {
  const response = await listHandler()(makeRequest({ agent }));
  const { agents } = (await response.json()) as { agents: { composerTools?: string[] }[] };

  return agents[0]?.composerTools;
}

function makeTurn({ persistence = Promise.resolve() }: { persistence?: Promise<void> } = {}) {
  const chunks: UIMessageChunk[] = [
    { type: 'start', messageId: 'assistant-1' },
    { type: 'text-start', id: 'text-1' },
    { type: 'text-delta', id: 'text-1', delta: 'hello' },
    { type: 'text-end', id: 'text-1' },
    { type: 'finish' },
  ];

  return {
    result: {
      text: Promise.resolve('hello'),
      totalUsage: Promise.resolve({ inputTokens: 1, outputTokens: 2 }),
      finishReason: Promise.resolve('stop'),
    },
    uiMessageStream: new ReadableStream<UIMessageChunk>({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk));

        controller.close();
      },
    }),
    persistence,
  };
}

function makeRequest({
  accept,
  agent = makeAgent(),
  allowed,
  body = { prompt: 'Hello' },
  authorizations,
  signal,
  slug = 'support',
  user = { id: 'user-1' },
}: {
  accept?: string;
  authorizations?: ReturnType<typeof vi.fn>;
  agent?: AgentInstance;
  allowed?: string[];
  body?: unknown;
  signal?: AbortSignal;
  slug?: string;
  user?: { id: string } | null;
} = {}): FrogBotRequest {
  const headers = new Headers({ 'content-type': 'application/json' });

  if (accept) headers.set('accept', accept);

  const request = new Request('http://localhost/api/agents/support', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  return Object.assign(request, {
    routeParams: { slug },
    frogbot: {
      agents: { support: agent },
      config: {
        ai: allowed
          ? {
              ...ai,
              access: { generate: ({ model }: { model: string }) => allowed.includes(model) },
            }
          : ai,
      },
      connections: authorizations ? { authorizations } : undefined,
      logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    },
    user,
  }) as unknown as FrogBotRequest;
}

function postHandler() {
  const { handler } = buildAgentEndpoints().find(
    ({ path, method }) => path === '/agents/:slug' && method === 'post',
  )!;

  return (req: FrogBotRequest) => routed(() => handler(req));
}

function listHandler() {
  return buildAgentEndpoints().find(({ path, method }) => path === '/agents' && method === 'get')!
    .handler;
}

function authorizationsHandler() {
  const { handler } = buildAgentEndpoints().find(
    ({ path, method }) => path === '/agents/:slug/authorizations' && method === 'get',
  )!;

  return (req: FrogBotRequest) => routed(() => handler(req));
}

describe('agent endpoints', () => {
  beforeEach(() => {
    listPendingCalls.mockReset().mockResolvedValue([]);
    releaseTurn.mockReset().mockResolvedValue(true);

    resolveChatContext.mockReset().mockImplementation(({ selection }) =>
      Promise.resolve({
        status: 'ready',
        chatId: 'chat-1',
        uiMessages: history,
        claim,
        selection,
      }),
    );

    streamTurn.mockReset().mockImplementation(() => Promise.resolve(makeTurn()));
  });

  it('returns the agent manifest', async () => {
    const agent = makeAgent();

    agent.config = {
      ...agent.config,
      profile: { name: 'Ada', avatar: '/ada.png' },
    };

    const response = await listHandler()(makeRequest({ agent }));

    expect(await response.json()).toEqual({
      defaultAgent: 'support',
      agents: [
        {
          slug: 'support',
          label: 'Ada',
          source: 'config',
          mode: 'all',
          defaultModel: 'openai/test',
          models: ['openai/test'],
        },
      ],
    });
  });

  it('names the tools that set a label in the manifest', async () => {
    const agent = makeAgent();
    const execute = () => 'ok';

    agent.config.tools = [
      {
        slug: 'fetch_url',
        label: 'Read web page',
        description: 'Fetch',
        inputSchema: z.object({}),
        execute,
      },
      { slug: 'plain', description: 'Plain', inputSchema: z.object({}), execute },
    ];

    const response = await listHandler()(makeRequest({ agent }));
    const { agents } = (await response.json()) as { agents: { toolLabels?: unknown }[] };

    expect(agents[0]?.toolLabels).toEqual({ fetch_url: 'Read web page' });
  });

  it("sends each piece tool's built-in icon by tool slug, and nothing for other tools", async () => {
    const agent = makeAgent();
    const action = <TSlug extends string>(slug: TSlug) => ({
      slug,
      label: slug,
      summary: slug,
      description: slug,
      input: z.object({}),
      run: () => Promise.resolve('ok'),
    });

    const notion = definePiece({
      slug: 'notion',
      label: 'Notion',
      icon: 'brand-notion',
      actions: [action('search')],
    })();

    const bare = definePiece({ slug: 'bare', label: 'Bare', actions: [action('run')] })();

    const custom = definePiece({
      slug: 'custom',
      label: 'Custom',
      icon: './src/Logo#Logo',
      actions: [action('go')],
    })();

    agent.config.tools = [
      notion.search,
      bare.run,
      custom.go,
      { slug: 'plain', description: 'Plain', inputSchema: z.object({}), execute: () => 'ok' },
    ];

    const req = makeRequest({ agent });

    req.i18n = { language: 'en', fallbackLanguage: 'en', t: (key: string) => key } as never;

    const response = await listHandler()(req);
    const { agents } = (await response.json()) as { agents: { toolIcons?: unknown }[] };

    expect(agents[0]?.toolIcons).toEqual({ [notion.search.slug]: 'brand-notion' });
  });

  it('names tools in the caller’s language and sends the agent’s detail level', async () => {
    const agent = makeAgent();

    agent.config.chat = { detail: 'focus' };

    agent.config.tools = [
      {
        slug: 'fetch_url',
        label: { en: 'Read web page', de: 'Webseite lesen' },
        description: 'Fetch',
        inputSchema: z.object({}),
        execute: () => 'ok',
      },
    ];

    const req = makeRequest({ agent });

    req.i18n = { language: 'de', fallbackLanguage: 'en', t: (key: string) => key } as never;

    const response = await listHandler()(req);
    const { agents } = (await response.json()) as {
      agents: { toolLabels?: unknown; detail?: unknown }[];
    };

    expect(agents[0]).toMatchObject({
      toolLabels: { fetch_url: 'Webseite lesen' },
      detail: 'focus',
    });
  });

  it('lists the tools whose card keeps its own row', async () => {
    const agent = makeAgent();
    const execute = () => 'ok';
    const card = '@frogbotai/ui/chat#Card';
    const inputSchema = z.object({});

    agent.config.tools = [
      { slug: 'todos', component: card, ownRow: true, description: 'T', inputSchema, execute },
      { slug: 'search', component: card, description: 'S', inputSchema, execute },
      { slug: 'chart', component: card, panel: true, description: 'C', inputSchema, execute },
      { slug: 'plain', description: 'P', inputSchema, execute },
    ];

    const response = await listHandler()(makeRequest({ agent }));
    const { agents } = (await response.json()) as { agents: { ownRowTools?: unknown }[] };

    expect(agents[0]?.ownRowTools).toEqual(['todos', 'chart']);
  });

  it('lists the tools whose waiting card shows in the composer', async () => {
    const agent = makeAgent();
    const execute = () => 'ok';
    const inputSchema = z.object({});

    agent.config.tools = [
      {
        slug: 'refund',
        approval: 'required',
        position: 'composer',
        description: 'R',
        inputSchema,
        execute,
      },
      { slug: 'archive', approval: 'ask', description: 'A', inputSchema, execute },
    ];

    agent.config.mcp = [
      mcpServer({
        name: 'github',
        type: 'remote',
        url: 'https://mcp.example.com',
        tools: { '*': { approval: 'ask', position: 'composer' } },
      }),
      mcpServer({
        name: 'linear',
        type: 'remote',
        url: 'https://mcp.example.com',
        tools: {
          'create issue': { approval: 'ask', position: 'composer' },
          list: { approval: 'ask' },
        },
      }),
    ];

    fakeCatalog(agent, {
      github: ['create_issue', 'list_repos'],
      linear: ['create issue', 'list'],
    });

    expect(await composerTools(agent)).toEqual([
      'refund',
      'github_create_issue',
      'github_list_repos',
      'linear_create_issue',
    ]);
  });

  it("keeps a `'*'` position on server `crm` to that server's own tools", async () => {
    const agent = makeAgent();
    const remote = { type: 'remote' as const, url: 'https://mcp.example.com' };

    agent.config.tools = [
      {
        slug: 'crm_notes',
        approval: 'ask',
        description: 'N',
        inputSchema: z.object({}),
        execute: () => 'ok',
      },
    ];

    agent.config.mcp = [
      mcpServer({
        name: 'crm',
        ...remote,
        tools: { '*': { approval: 'ask', position: 'composer' } },
      }),
      mcpServer({ name: 'crm_admin', ...remote, tools: { '*': { approval: 'ask' } } }),
    ];

    fakeCatalog(agent, { crm: ['delete_contact'], crm_admin: ['reset'] });

    expect(await composerTools(agent)).toEqual(['crm_delete_contact']);
  });

  it('names MCP tools as a run does when a server without position takes the name first', async () => {
    const agent = makeAgent();
    const remote = { type: 'remote' as const, url: 'https://mcp.example.com' };

    agent.config.mcp = [
      mcpServer({ name: 'crm', ...remote, tools: { '*': { approval: 'ask' } } }),
      mcpServer({
        name: 'crm_admin',
        ...remote,
        tools: { '*': { approval: 'ask', position: 'composer' } },
      }),
    ];

    fakeCatalog(agent, { crm: ['admin_reset'], crm_admin: ['reset', 'purge'] });

    expect(await composerTools(agent)).toEqual(['crm_admin_purge']);
  });

  it("lets a tool's own entry without position override a `'*'` position, as for approval", async () => {
    const agent = makeAgent();

    agent.config.mcp = [
      mcpServer({
        name: 'crm',
        type: 'remote',
        url: 'https://mcp.example.com',
        tools: { '*': { approval: 'ask', position: 'composer' }, search: { approval: 'ask' } },
      }),
    ];

    fakeCatalog(agent, { crm: ['delete_contact', 'search'] });

    expect(await composerTools(agent)).toEqual(['crm_delete_contact']);
  });

  it('leaves composerTools out when no tool sets position', async () => {
    const response = await listHandler()(makeRequest({ agent: makeAgent() }));
    const { agents } = (await response.json()) as { agents: Record<string, unknown>[] };

    expect(agents[0]).not.toHaveProperty('composerTools');
  });

  it('names the tools that change an artifact in the manifest', async () => {
    const agent = makeAgent();
    const execute = () => 'ok';

    agent.config.tools = [
      {
        slug: 'slides_add_slide',
        artifact: true,
        description: 'Add a slide',
        inputSchema: z.object({}),
        execute,
      },
      { slug: 'plain', description: 'Plain', inputSchema: z.object({}), execute },
    ];

    const response = await listHandler()(makeRequest({ agent }));
    const { agents } = (await response.json()) as {
      agents: { artifactTools?: unknown; ownRowTools?: unknown }[];
    };

    expect(agents[0]).toMatchObject({
      artifactTools: ['slides_add_slide'],
      ownRowTools: ['slides_add_slide'],
    });
  });

  it('filters the manifest for a restricted user', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_THINKER, LOCAL_PLAIN];

    const req = makeRequest({ agent, allowed: ['local/plain'] });

    const response = await listHandler()(req);

    expect(await response.json()).toEqual({
      defaultAgent: 'support',
      agents: [
        {
          slug: 'support',
          label: 'support',
          source: 'config',
          mode: 'all',
          defaultModel: 'local/plain',
          models: ['local/plain'],
        },
      ],
    });
  });

  it('rejects a user-blocked model before creating a chat or saving a message', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_PLAIN];

    const req = makeRequest({
      agent,
      allowed: ['local/plain'],
      body: { prompt: 'Hello', model: 'openai/test' },
    });

    const response = await postHandler()(req);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'agent.model-not-allowed',
      detail: "Model 'openai/test' is not allowed for this user. Allowed: 'local/plain'",
    });
    expect(resolveChatContext).not.toHaveBeenCalled();
    expect(streamTurn).not.toHaveBeenCalled();
  });

  it('runs an offered model allowed for a restricted user', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_PLAIN];

    const req = makeRequest({
      agent,
      allowed: ['local/plain'],
      body: { prompt: 'Hello', model: 'local/plain' },
    });

    const response = await postHandler()(req);

    expect(response.status).toBe(200);
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({ req, selection: { model: 'local/plain' } }),
    );
  });

  it('runs the user fallback when no model is named', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_PLAIN];

    const req = makeRequest({ agent, allowed: ['local/plain'] });
    const runModel = vi.fn();

    streamTurn.mockImplementation(async ({ agent: current, req: request, selection }) => {
      const resolved = await assertStoredSelection({
        agent: current,
        config: request.frogbot.config.ai!,
        selection,
        req: request,
      });

      runModel(resolved.model);

      return makeTurn();
    });

    const response = await postHandler()(req);

    expect(response.status).toBe(200);
    expect(runModel).toHaveBeenCalledWith('local/plain');
  });

  it('advertises reasoning options only for allowed models that offer them', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_THINKER, LOCAL_PLAIN];

    const response = await listHandler()(makeRequest({ agent }));

    expect(await response.json()).toMatchObject({
      agents: [
        {
          models: ['openai/test', 'local/thinker', 'local/plain'],
          reasoning: {
            'local/thinker': [
              { key: 'low', label: 'Low' },
              { key: 'high', label: 'High' },
            ],
          },
        },
      ],
    });
  });

  it('returns authorization preflight requirements and requires authentication', async () => {
    const sheets = definePiece({
      slug: 'google-sheets',
      label: 'Google Sheets',
      auth: z.string(),
      client: ({ auth }: { auth: unknown }) => ({ auth }),
      oauth: {
        authorizationUrl: 'https://example.com/authorize',
        tokenUrl: 'https://example.com/token',
        scopes: { catalog: { sheets: 'sheets' }, defaults: ['sheets'] },
        toAuth: ({ tokens }) => tokens.access_token,
      },
      actions: [
        {
          slug: 'find',
          description: 'Find rows',
          input: z.object({}),
          run: () => Promise.resolve([]),
        },
      ],
    })({ slug: 'sheets', oauth: { clientId: 'client-id', clientSecret: 'client-secret' } });

    const requirements = [
      { piece: 'google-sheets', oauth: true, secret: false, scopes: ['sheets'] },
    ];

    const authorizations = vi.fn().mockResolvedValue(requirements);
    const agent = makeAgent();
    agent.config.tools = pieceInstanceTools(sheets);
    const req = makeRequest({ agent, authorizations });
    const response = await authorizationsHandler()(req);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      authorizations: requirements,
    });
    expect(authorizations).toHaveBeenCalledWith({
      pieces: [sheets],
      req,
    });

    authorizations.mockClear();
    const anonymous = await authorizationsHandler()(makeRequest({ user: null, authorizations }));

    expect(anonymous.status).toBe(401);
    expect(authorizations).not.toHaveBeenCalled();
  });

  it('resolves the chat context from the prompt, chat id, and delivery', async () => {
    const agent = makeAgent();
    const req = makeRequest({
      agent,
      body: { prompt: 'Hello', chatId: 'chat-1', delivery: 'steer' },
    });

    await postHandler()(req);

    expect(resolveChatContext).toHaveBeenCalledWith({
      req,
      agentSlug: 'support',
      chatId: 'chat-1',
      incoming: [
        { id: expect.any(String), role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
      ],
      selection: {},
      tools: agent.aiAgent.tools,
      delivery: 'steer',
    });
  });

  it('returns a completed JSON result after the turn is persisted', async () => {
    const persisted = Promise.withResolvers<void>();

    streamTurn.mockResolvedValue(makeTurn({ persistence: persisted.promise }));

    const pending = postHandler()(makeRequest({ accept: 'text/plain' }));

    await vi.waitFor(() => expect(streamTurn).toHaveBeenCalledOnce());

    expect(listPendingCalls).not.toHaveBeenCalled();

    persisted.resolve();

    const response = await pending;

    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      status: 'completed',
      text: 'hello',
      usage: { inputTokens: 1, outputTokens: 2 },
      finishReason: 'stop',
      authorizations: [],
      chatId: 'chat-1',
    });
  });

  it('reports pending client tool calls as awaiting input', async () => {
    listPendingCalls.mockResolvedValue([pendingCall]);

    const req = makeRequest();
    const response = await postHandler()(req);

    expect(listPendingCalls).toHaveBeenCalledWith({ req, chatId: 'chat-1' });
    expect(await response.json()).toMatchObject({
      status: 'awaiting-input',
      chatId: 'chat-1',
      pending: [pendingCall],
    });
  });

  it('fails JSON requests on stream errors instead of encoding them as chunks', async () => {
    const req = makeRequest();

    await postHandler()(req);

    const { onError } = streamTurn.mock.calls[0][0] as { onError?: (error: unknown) => string };
    const failure = new Error('model failed');

    expect(() => onError?.(failure)).toThrow(failure);
  });

  it('rejects the JSON response when the turn fails to persist', async () => {
    streamTurn.mockResolvedValue(
      makeTurn({ persistence: Promise.reject(frogbotError('turn.write-conflict', 'lost')) }),
    );

    const response = await postHandler()(makeRequest());

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'turn.write-conflict', detail: 'lost' });
  });

  it('streams the turn for an explicit text/event-stream media range', async () => {
    const response = await postHandler()(
      makeRequest({ accept: 'application/json, text/event-stream; q=1' }),
    );

    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(response.headers.get('X-FrogBot-Chat-Id')).toBe('chat-1');
    expect(await response.text()).toContain(
      'data: {"type":"text-delta","id":"text-1","delta":"hello"}',
    );
    expect(streamTurn).toHaveBeenCalledWith(
      expect.not.objectContaining({ onError: expect.anything() }),
    );
    expect(listPendingCalls).not.toHaveBeenCalled();
  });

  it('runs the claimed turn with every client tool kind and the request signal', async () => {
    const controller = new AbortController();
    const agent = makeAgent();
    agent.config.tools = [question];
    const req = makeRequest({ agent, signal: controller.signal });

    await postHandler()(req);

    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        req,
        agent,
        claim,
        uiMessages: history,
        strictAttachments: true,
        selection: {},
        clientTools: { kinds: ['question'], approval: true },
        abortSignal: req.signal,
      }),
    );
  });

  it('rejects malformed UI messages with 400', async () => {
    const response = await postHandler()(
      makeRequest({
        body: { messages: [{ role: 'user' }] },
      }),
    );

    expect(response.status).toBe(400);
    expect(resolveChatContext).not.toHaveBeenCalled();
  });

  it.each(['local/plain', 'x/test'])('rejects %s outside a single-model agent', async (model) => {
    const response = await postHandler()(makeRequest({ body: { prompt: 'Hello', model } }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'agent.model-not-allowed',
      detail: `Model '${model}' is not allowed for agent 'support'. Allowed: 'openai/test'`,
    });
    expect(resolveChatContext).not.toHaveBeenCalled();
  });

  it('rejects a configured chat model outside explicit agent options before creating a chat', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_THINKER, LOCAL_PLAIN];

    const response = await postHandler()(
      makeRequest({ agent, body: { prompt: 'Hello', model: 'local/deep' } }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'agent.model-not-allowed',
      detail:
        "Model 'local/deep' is not allowed for agent 'support'. Allowed: 'openai/test', 'local/thinker', 'local/plain'",
    });
    expect(resolveChatContext).not.toHaveBeenCalled();
    expect(streamTurn).not.toHaveBeenCalled();
  });

  it('passes an allowed model to the turn', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, OPENAI_OTHER];

    const response = await postHandler()(
      makeRequest({ agent, body: { prompt: 'Hello', model: 'openai/other' } }),
    );

    expect(response.status).toBe(200);
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { model: 'openai/other' } }),
    );
  });

  it('stores and runs the selected model and reasoning option', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_THINKER];

    const response = await postHandler()(
      makeRequest({ agent, body: { prompt: 'Hello', model: 'local/thinker', reasoning: 'high' } }),
    );

    expect(response.status).toBe(200);
    expect(resolveChatContext).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { model: 'local/thinker', reasoning: 'high' } }),
    );
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { model: 'local/thinker', reasoning: 'high' } }),
    );
  });

  it('runs the selection resolved by the chat context rather than the body', async () => {
    const agent = makeAgent();

    agent.config.model.options = [OPENAI_TEST, LOCAL_THINKER, LOCAL_PLAIN];

    resolveChatContext.mockResolvedValue({
      status: 'ready',
      chatId: 'chat-1',
      uiMessages: history,
      claim,
      selection: { model: 'local/thinker', reasoning: 'low' },
    });

    await postHandler()(
      makeRequest({ agent, body: { messages: history, chatId: 'chat-1', model: 'local/plain' } }),
    );

    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { model: 'local/thinker', reasoning: 'low' } }),
    );
  });

  const NO_REASONING = 'It has no reasoning options';

  it.each([
    ['text/plain', { model: 'local/plain', reasoning: 'high' }, 'local/plain', NO_REASONING],
    ['text/event-stream', { model: 'local/plain', reasoning: 'high' }, 'local/plain', NO_REASONING],
    ['text/plain', { reasoning: 'high' }, 'openai/test', NO_REASONING],
    ['text/plain', { model: 'local/deep', reasoning: 'high' }, 'local/deep', "Allowed: 'max'"],
  ])(
    'rejects an unavailable reasoning option before the chat is resolved (%s, %o)',
    async (accept, selection, model, allowed) => {
      const agent = makeAgent();

      agent.config.model.options = [OPENAI_TEST, LOCAL_THINKER, LOCAL_DEEP, LOCAL_PLAIN];

      const response = await postHandler()(
        makeRequest({ accept, agent, body: { prompt: 'Hello', ...selection } }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: 'agent.reasoning-unavailable',
        detail: `Reasoning option 'high' is not available for model '${model}'. ${allowed}`,
      });
      expect(resolveChatContext).not.toHaveBeenCalled();
      expect(streamTurn).not.toHaveBeenCalled();
    },
  );

  it('rejects a disallowed model with 403 even when the reasoning option exists', async () => {
    const response = await postHandler()(
      makeRequest({ body: { prompt: 'Hello', model: 'local/thinker', reasoning: 'high' } }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'agent.model-not-allowed',
      detail: "Model 'local/thinker' is not allowed for agent 'support'. Allowed: 'openai/test'",
    });
    expect(resolveChatContext).not.toHaveBeenCalled();
  });

  it.each([
    [
      { prompt: 'Hello', reasoning: 5 },
      '`reasoning`: Invalid input: expected string, received number',
    ],
    [{ prompt: 'Hello', model: '' }, '`model`: Too small: expected string to have >=1 characters'],
    [{ prompt: 'Hello', effort: 'high' }, 'Unrecognized key: "effort"'],
    [{ chatId: 'chat-1' }, 'Body must include either `prompt` (string) or `messages` (array)'],
    [
      { prompt: 'Hello', messages: history },
      'Body must include either `prompt` (string) or `messages` (array)',
    ],
  ])('names the invalid body field for %o', async (body, error) => {
    const response = await postHandler()(makeRequest({ body }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'request.invalid', detail: error });
    expect(resolveChatContext).not.toHaveBeenCalled();
  });

  it('accepts stable file references and loads them strictly in the turn', async () => {
    const parts = [
      { type: 'text', text: 'Read' },
      { type: 'file-reference', id: 'file-1', filename: 'client.txt', mediaType: 'text/plain' },
    ] as UIMessage['parts'];

    const uiMessages: UIMessage[] = [{ id: 'one', role: 'user', parts }];

    resolveChatContext.mockResolvedValue({
      status: 'ready',
      chatId: 'chat-1',
      uiMessages,
      claim,
      selection: {},
    });

    const request = makeRequest({
      accept: 'text/event-stream',
      body: { messages: uiMessages },
    });

    await postHandler()(request);

    expect(resolveChatContext).toHaveBeenCalledWith(
      expect.objectContaining({ incoming: [expect.objectContaining({ parts })] }),
    );
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({ uiMessages, strictAttachments: true }),
    );
  });

  it('returns the attachment error status when the turn cannot load a file', async () => {
    streamTurn.mockRejectedValue(frogbotError('chat.file-not-found', 'missing file'));

    const response = await postHandler()(makeRequest());

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      code: 'chat.file-not-found',
      detail: 'missing file',
    });
  });

  it('returns 202 with the queued message when the chat is busy', async () => {
    resolveChatContext.mockResolvedValue({
      status: 'queued',
      chatId: 'chat-1',
      messageId: 'u1',
      delivery: 'queue',
    });

    const response = await postHandler()(makeRequest({ body: { prompt: 'Hi', chatId: 'chat-1' } }));

    expect(response.status).toBe(202);
    expect(response.headers.get('X-FrogBot-Chat-Id')).toBe('chat-1');
    expect(await response.json()).toEqual({
      status: 'queued',
      chatId: 'chat-1',
      messageId: 'u1',
      delivery: 'queue',
    });
    expect(streamTurn).not.toHaveBeenCalled();
  });

  it('streams a transient queued chunk when the chat is busy', async () => {
    resolveChatContext.mockResolvedValue({
      status: 'queued',
      chatId: 'chat-1',
      messageId: 'u1',
      delivery: 'steer',
    });

    const response = await postHandler()(
      makeRequest({ accept: 'text/event-stream', body: { prompt: 'Hi', chatId: 'chat-1' } }),
    );

    expect(response.headers.get('X-FrogBot-Chat-Id')).toBe('chat-1');
    expect(await response.text()).toContain(
      'data: {"type":"data-queued","data":{"messageId":"u1","delivery":"steer"},"transient":true}',
    );
    expect(streamTurn).not.toHaveBeenCalled();
  });

  it('hides an unexpected agent error behind internal', async () => {
    streamTurn.mockRejectedValue(Object.assign(new Error('secret detail'), { statusCode: 403 }));

    const response = await postHandler()(makeRequest());
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({ code: 'internal' });
    expect(text).not.toContain('secret detail');
  });

  it('returns the turn error code with its status', async () => {
    resolveChatContext.mockRejectedValue(
      frogbotError('turn.in-progress', 'This chat already has a turn in progress.'),
    );

    const response = await postHandler()(makeRequest({ body: { prompt: 'Hi', chatId: 'chat-1' } }));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      detail: 'This chat already has a turn in progress.',
      code: 'turn.in-progress',
    });
  });

  it('propagates chat load failures as their status', async () => {
    resolveChatContext.mockRejectedValue(frogbotError('doc.not-found', 'not found'));

    const response = await postHandler()(
      makeRequest({ body: { prompt: 'Hello', chatId: 'gone' } }),
    );

    expect(response.status).toBe(404);
    expect(streamTurn).not.toHaveBeenCalled();
  });

  it('checks agent access before resolving the chat', async () => {
    const agent = makeAgent();
    agent.config.access = () => false;

    const response = await postHandler()(
      makeRequest({ agent, body: { prompt: 'Hello', chatId: 'chat-7' } }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: 'agent.access-denied',
      detail: "Access denied for agent 'support'.",
    });
    expect(resolveChatContext).not.toHaveBeenCalled();
    expect(streamTurn).not.toHaveBeenCalled();
  });

  it('asks an anonymous caller to sign in with 401', async () => {
    const response = await postHandler()(makeRequest({ user: null, body: { prompt: 'Hello' } }));

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: 'auth.unauthenticated',
      detail: "Agent 'support' needs a signed-in user.",
    });
    expect(resolveChatContext).not.toHaveBeenCalled();
  });

  it('answers 500 with the cause and logs it when the access function throws', async () => {
    const agent = makeAgent();
    const crash = new TypeError("Cannot read properties of undefined (reading 'includes')");

    agent.config.access = () => {
      throw crash;
    };

    const req = makeRequest({ agent, body: { prompt: 'Hello' } });

    const response = await postHandler()(req);

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: 'agent.access-error',
      detail: "Access function for agent 'support' threw. The server log has the error.",
    });
    expect(req.frogbot.logger.error).toHaveBeenCalledWith(
      { err: crash, agent: 'support' },
      '[frogbot] Agent access threw',
    );
    expect(resolveChatContext).not.toHaveBeenCalled();
  });

  it('names the field and reason for invalid messages', async () => {
    const response = await postHandler()(
      makeRequest({
        body: { messages: [{ id: 'm1', role: 'user', parts: [{ type: 'txt', text: 'Hi' }] }] },
      }),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).detail).toMatch(
      /^`messages\[0\]\.parts\[0\]\.type`: Invalid UI message part type\. .*"data-" or "tool-", received 'txt'$/,
    );
  });

  it('runs anonymous turns after agent access succeeds', async () => {
    const agent = makeAgent();
    const access = vi.fn(() => true);
    agent.config.access = access;

    const response = await postHandler()(makeRequest({ agent, user: null }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ chatId: 'chat-1', authorizations: [] });
    expect(access).toHaveBeenCalledOnce();
    expect(streamTurn).toHaveBeenCalledWith(expect.not.objectContaining({ overrideAccess: true }));
  });

  it('returns a bodyless 499 when the inbound request is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    streamTurn.mockRejectedValue(new DOMException('aborted', 'AbortError'));

    const response = await postHandler()(makeRequest({ signal: controller.signal }));

    expect(response.status).toBe(499);
    expect(await response.text()).toBe('');
  });

  it('returns 404 for unknown agent slugs', async () => {
    const response = await postHandler()(makeRequest({ slug: 'missing' }));

    expect(response.status).toBe(404);
  });
});
