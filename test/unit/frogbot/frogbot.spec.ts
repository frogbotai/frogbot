import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import { buildManifestEndpoint } from '../../../packages/frogbot/src/chat/manifest.js';
import type { FrogBotSanitizedConfig } from '../../../packages/frogbot/src/config/sanitized.js';
import { createCredentialEncryption } from '../../../packages/frogbot/src/connections/encryption.js';
import { FrogBot, initFrogBotFromPayload } from '../../../packages/frogbot/src/frogbot.js';
import { definePiece } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createGatewayHandler } from '../../../packages/frogbot/src/server/gateway.js';
import { TriggerSubscriptions } from '../../../packages/frogbot/src/triggers/subscriptions.js';
import type { FrogBotRequest } from '../../../packages/frogbot/src/types/request.js';
import { defineEchoPiece } from './triggers/fixtures/piece-echo.js';

const { ensureAutonumbers } = vi.hoisted(() => ({
  ensureAutonumbers: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../../packages/frogbot/src/fields/baseFields/autonumber/counter.js', () => ({
  ensureAutonumbers,
}));

vi.mock('payload', () => {
  let mockPayload = createMockPayload();

  return {
    APIError: class APIError extends Error {
      constructor(
        message: string,
        readonly status = 500,
        readonly data: unknown = null,
        readonly isPublic = false,
      ) {
        super(message);
      }
    },
    getPayload: vi.fn(() => mockPayload),
    createPayloadRequest: vi.fn(({ req }) => ({ ...req, payload: mockPayload })),
    handleEndpoints: vi.fn(() => new Response('ok')),
    __getMockPayload: () => mockPayload,
    __resetMockPayload: () => {
      mockPayload = createMockPayload();
    },
  };
});

function createMockPayload() {
  return {
    config: {
      collections: [
        { slug: 'posts', admin: {}, custom: { frogbot: { auth: false } } },
        { slug: 'users', admin: {}, custom: { frogbot: { auth: true } } },
        { slug: 'payload-preferences', admin: {}, custom: {} },
        { slug: 'payload-migrations', admin: {}, custom: {} },
      ],
      serverURL: 'http://localhost:3000',
    },
    db: { find: vi.fn(), create: vi.fn() },
    secret: 'test-secret-min-32-chars-long-for-jwt',
    logger: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      trace: vi.fn(),
      fatal: vi.fn(),
    },
    kv: { get: vi.fn(), set: vi.fn() },
    email: { sendEmail: vi.fn() },

    find: vi.fn(),
    findByID: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    count: vi.fn(),
    duplicate: vi.fn(),
    findDistinct: vi.fn(),
    jobs: { queue: vi.fn() },

    findVersions: vi.fn(),
    findVersionByID: vi.fn(),
    countVersions: vi.fn(),
    restoreVersion: vi.fn(),

    auth: vi.fn(),
    login: vi.fn(),
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
    verifyEmail: vi.fn(),
    unlock: vi.fn(),

    encrypt: vi.fn((t: string) => `enc_${t}`),
    decrypt: vi.fn((t: string) => t.replace('enc_', '')),
    getAdminURL: vi.fn(() => 'http://localhost:3000/admin'),
    getAPIURL: vi.fn(() => 'http://localhost:3000/api'),
    destroy: vi.fn(),
  };
}

async function mockPayload() {
  const payloadMod = await import('payload');

  return (
    payloadMod as unknown as {
      __getMockPayload: () => ReturnType<typeof createMockPayload> & {
        config: { onInit?: (payload: unknown) => Promise<void> | void };
      };
    }
  ).__getMockPayload();
}

function emailWarnings(warn: ReturnType<typeof vi.fn>) {
  return warn.mock.calls.filter(([message]) =>
    String(message).includes('No email adapter provided'),
  );
}

function makeConfig(): FrogBotSanitizedConfig {
  return {
    admin: { user: 'users' },
    collections: [
      { slug: 'posts', auth: false },
      { slug: 'users', auth: true },
    ],
    secret: 'test-secret-min-32-chars-long-for-jwt',
    custom: {},
    blocks: [],
    cookiePrefix: 'frogbot',
    routes: {
      admin: '/',
      api: '/api',
      graphQL: '/graphql',
      graphQLPlayground: '/graphql-playground',
    },
    serverURL: '',
    chat: { enabled: false },
    cli: { commands: {}, deployTargets: {} },
    connections: {
      enabled: false,
      encryption: createCredentialEncryption({ secret: 'test-secret-min-32-chars-long-for-jwt' }),
      entries: {},
      apps: {},
    },
    pieces: { instances: [] },
    settings: [],
    _internal: {
      payloadConfig: Promise.resolve({} as any),
      noEmail: true,
      triggers: {},
      autonumbers: [],
      autonumberKeys: [],
    },
  };
}

function withAI(config: FrogBotSanitizedConfig): FrogBotSanitizedConfig {
  config.ai = {
    providers: { openai: { apiKey: 'sk-test' } },
    routers: {},
    compaction: { auto: true, keep: 15_000 },
    hooks: {
      beforeOperation: [],
      beforeUpstream: [],
      afterUpstream: [],
      afterError: [],
      afterOperation: [],
    },
    access: {
      generate: ({ req }) => !!req.user,
      embed: ({ req }) => !!req.user,
      transcribe: ({ req }) => !!req.user,
      rerank: ({ req }) => !!req.user,
      evaluate: ({ req }) => !!req.user,
    },
    telemetry: { enabled: false },
    usage: { slug: 'usage-logs' },
    _internal: { deploymentId: 'test' },
  };

  return config;
}

async function setup() {
  const frogbot = new FrogBot();
  await frogbot.init({ config: makeConfig(), disableOnInit: true });

  return frogbot;
}

beforeEach(async () => {
  const payloadMod = await import('payload');
  (payloadMod as unknown as { __resetMockPayload: () => void }).__resetMockPayload();
});

describe('FrogBot class', () => {
  describe('init + collections registry', () => {
    it('initializes a public FrogBot class instance', async () => {
      const frogbot = await setup();

      expect(frogbot).toBeInstanceOf(FrogBot);
    });

    it('rejects database access before initialization', () => {
      const frogbot = new FrogBot();

      expect(() => frogbot.db).toThrow('FrogBot is not initialized');
    });

    it('builds a collections registry keyed by slug', async () => {
      const frogbot = await setup();

      expect(Object.keys(frogbot.collections)).toEqual(['posts', 'users']);
    });

    it('filters out Payload-internal slugs that start with `payload-`', async () => {
      const frogbot = await setup();

      expect(frogbot.collections['payload-preferences']).toBeUndefined();
      expect(frogbot.collections['payload-migrations']).toBeUndefined();
    });

    it('sets secret from Payload', async () => {
      const frogbot = await setup();

      expect(frogbot.secret).toBe('test-secret-min-32-chars-long-for-jwt');
    });

    it('sets logger from Payload', async () => {
      const frogbot = await setup();

      expect(frogbot.logger).toBeDefined();
      expect(typeof frogbot.logger.info).toBe('function');
    });

    it('warns once through the initialized logger when email is omitted', async () => {
      const frogbot = await setup();

      expect(emailWarnings(frogbot.logger.warn as ReturnType<typeof vi.fn>)).toHaveLength(1);
    });

    it('does not warn when email is configured', async () => {
      const config = makeConfig();
      config._internal.noEmail = false;
      const frogbot = new FrogBot();

      await frogbot.init({ config, disableOnInit: true });

      expect(emailWarnings(frogbot.logger.warn as ReturnType<typeof vi.fn>)).toHaveLength(0);
    });

    it('leaves gateway undefined when no ai config is present', async () => {
      const frogbot = await setup();

      expect(frogbot.gateway).toBeUndefined();
    });

    it('creates the embedded gateway when ai is configured', async () => {
      const config = withAI(makeConfig());
      const frogbot = new FrogBot();
      await frogbot.init({ config, disableOnInit: true });

      expect(frogbot.gateway).toBeDefined();
      expect(typeof frogbot.gateway!.chatModel).toBe('function');
    });

    it('returns the lifecycle-created instance when Payload initialization wins', async () => {
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      const lifecycleFrogBot = new FrogBot();
      const { registerFrogBotInstance } =
        await import('../../../packages/frogbot/src/instanceRegistry.js');

      registerFrogBotInstance(payload, lifecycleFrogBot);

      const result = await new FrogBot().init({ config: makeConfig(), disableOnInit: true });

      expect(result).toBe(lifecycleFrogBot);
    });

    it('refreshes config-derived registries for the same Payload instance', async () => {
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      const firstAccess = vi.fn(() => true);
      const secondAccess = vi.fn(() => false);
      const firstConfig = withAI(makeConfig());

      firstConfig.agents = [
        {
          slug: 'assistant',
          model: { default: 'openai/gpt-6-sol', options: ['openai/gpt-6-sol'] },
          instructions: 'first',
          access: firstAccess,
        },
      ];

      const onInit = vi.fn();
      const frogbot = await new FrogBot().init({ config: firstConfig, onInit });
      const firstAgent = frogbot.agents.assistant;
      const firstGateway = frogbot.gateway;
      const firstConnections = frogbot.connections;

      await expect(new FrogBot().init({ config: firstConfig, onInit })).resolves.toBe(frogbot);
      expect(frogbot.agents.assistant).toBe(firstAgent);

      payload.config.collections = [
        { slug: 'articles', admin: {}, custom: { frogbot: { auth: false } } },
        { slug: 'payload-preferences', admin: {}, custom: {} },
      ];

      const secondConfig = withAI(makeConfig());

      secondConfig.agents = [
        {
          slug: 'assistant',
          model: { default: 'openai/gpt-6-sol', options: ['openai/gpt-6-sol'] },
          instructions: 'second',
          access: secondAccess,
        },
      ];

      await expect(new FrogBot().init({ config: secondConfig, onInit })).resolves.toBe(frogbot);

      expect(frogbot.config).toBe(secondConfig);
      expect(frogbot.agents.assistant).not.toBe(firstAgent);
      expect(frogbot.agents.assistant.config.instructions).toBe('second');
      await expect(
        Promise.resolve(
          frogbot.agents.assistant.config.access?.({
            req: {} as never,
            agent: frogbot.agents.assistant,
          }),
        ),
      ).resolves.toBe(false);
      expect(frogbot.gateway).not.toBe(firstGateway);
      expect(frogbot.connections).not.toBe(firstConnections);
      expect(Object.keys(frogbot.collections)).toEqual(['articles']);
      expect(onInit).toHaveBeenCalledOnce();
    });

    it('keeps Payload initialization off the public instance API', () => {
      type HasInitFromPayload = 'initFromPayload' extends keyof FrogBot ? true : false;

      expectTypeOf<HasInitFromPayload>().toEqualTypeOf<false>();

      expect(new FrogBot()).not.toHaveProperty('initFromPayload');
    });
  });

  describe('onInit', () => {
    it('calls onInit from options when not disabled', async () => {
      const onInit = vi.fn();
      const frogbot = new FrogBot();
      await frogbot.init({ config: makeConfig(), onInit });

      expect(onInit).toHaveBeenCalledWith(frogbot);
    });

    it('calls onInit from config when not disabled', async () => {
      const onInit = vi.fn();
      const config = makeConfig();
      config.onInit = onInit;
      const frogbot = new FrogBot();
      await frogbot.init({ config });

      expect(onInit).toHaveBeenCalledWith(frogbot);
    });

    it('does not call any onInit callback when disableOnInit is true', async () => {
      const optionOnInit = vi.fn();
      const configOnInit = vi.fn();
      const config = makeConfig();
      config.onInit = configOnInit;
      const frogbot = new FrogBot();
      await frogbot.init({ config, onInit: optionOnInit, disableOnInit: true });

      expect(optionOnInit).not.toHaveBeenCalled();
      expect(configOnInit).not.toHaveBeenCalled();
    });

    it('does not run the built Payload config onInit when disableOnInit is true', async () => {
      const payloadOnInit = vi.fn();

      (await mockPayload()).config.onInit = payloadOnInit;

      await new FrogBot().init({ config: makeConfig(), disableOnInit: true });

      expect(payloadOnInit).not.toHaveBeenCalled();
    });

    it('does not run the built Payload config onInit again when Payload starts FrogBot', async () => {
      const payload = await mockPayload();
      const payloadOnInit = vi.fn();
      const configOnInit = vi.fn();
      const config = makeConfig();

      config.onInit = configOnInit;
      payload.config.onInit = payloadOnInit;

      await initFrogBotFromPayload(payload as never, config);

      expect(payloadOnInit).not.toHaveBeenCalled();
      expect(configOnInit).toHaveBeenCalledOnce();
    });

    it('rejects init when the built Payload config onInit throws', async () => {
      const error = new Error('ContainerNotFound');
      const configOnInit = vi.fn();
      const config = makeConfig();

      config.onInit = configOnInit;
      (await mockPayload()).config.onInit = () => Promise.reject(error);

      await expect(new FrogBot().init({ config })).rejects.toBe(error);
      expect(configOnInit).not.toHaveBeenCalled();
    });
  });

  describe('trigger reconciliation', () => {
    let reconcile: MockInstance<TriggerSubscriptions['reconcile']>;

    beforeEach(() => {
      reconcile = vi
        .spyOn(TriggerSubscriptions.prototype, 'reconcile')
        .mockResolvedValue(undefined);
    });

    afterEach(() => {
      reconcile.mockRestore();
    });

    it('skips trigger reconciliation at boot without agent triggers or channels', async () => {
      const frogbot = new FrogBot();

      await frogbot.init({ config: makeConfig() });

      expect(reconcile).not.toHaveBeenCalled();
      expect(frogbot.logger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('Trigger reconciliation failed'),
      );
    });

    it('reconciles triggers at boot when an agent declares a trigger', async () => {
      const config = makeConfig();

      config._internal.triggers = {
        echo: { instance: defineEchoPiece(definePiece)({ prefix: '' }), subscribers: [] },
      };

      await new FrogBot().init({ config });

      expect(reconcile).toHaveBeenCalledTimes(1);
    });

    it('does not reconcile when disableOnInit is true', async () => {
      const config = makeConfig();

      config._internal.triggers = {
        echo: { instance: defineEchoPiece(definePiece)({ prefix: '' }), subscribers: [] },
      };

      await new FrogBot().init({ config, disableOnInit: true });

      expect(reconcile).not.toHaveBeenCalled();
    });
  });

  describe('autonumber startup run', () => {
    function withAutonumber(): FrogBotSanitizedConfig {
      const config = makeConfig();

      config._internal.autonumbers = [{ collection: 'posts', path: 'number' }];

      return config;
    }

    beforeEach(() => {
      ensureAutonumbers.mockClear();
    });

    it('numbers existing records at boot when a collection has an autonumber field', async () => {
      const frogbot = await new FrogBot().init({ config: withAutonumber() });

      expect(ensureAutonumbers).toHaveBeenCalledExactlyOnceWith(frogbot);
    });

    it('finishes the run before onInit starts', async () => {
      const order: string[] = [];

      ensureAutonumbers.mockImplementationOnce(async () => {
        await Promise.resolve();

        order.push('autonumbers');
      });

      const config = withAutonumber();

      config.onInit = () => {
        order.push('config onInit');
      };

      await new FrogBot().init({ config, onInit: () => void order.push('onInit') });

      expect(order).toEqual(['autonumbers', 'onInit', 'config onInit']);
    });

    it('runs the built Payload config onInit first, once', async () => {
      const order: string[] = [];
      const payload = await mockPayload();

      ensureAutonumbers.mockImplementationOnce(() => {
        order.push('autonumbers');

        return Promise.resolve();
      });

      payload.config.onInit = vi.fn(async (received: unknown) => {
        await Promise.resolve();

        expect(received).toBe(payload);

        order.push('payload onInit');
      });

      const config = withAutonumber();

      config.onInit = () => {
        order.push('config onInit');
      };

      await new FrogBot().init({ config, onInit: () => void order.push('onInit') });

      expect(order).toEqual(['payload onInit', 'autonumbers', 'onInit', 'config onInit']);
      expect(payload.config.onInit).toHaveBeenCalledOnce();
    });

    it('skips the run without autonumber fields', async () => {
      await new FrogBot().init({ config: makeConfig() });

      expect(ensureAutonumbers).not.toHaveBeenCalled();
    });

    it('skips the run when disableOnInit is true', async () => {
      await new FrogBot().init({ config: withAutonumber(), disableOnInit: true });

      expect(ensureAutonumbers).not.toHaveBeenCalled();
    });
  });

  describe('CRUD methods', () => {
    it('exposes find/findByID/create/update/delete/count as async methods', async () => {
      const frogbot = await setup();
      const methods = ['find', 'findByID', 'create', 'update', 'delete', 'count'] as const;

      for (const method of methods) {
        expect(typeof frogbot[method]).toBe('function');
      }
    });

    it('find delegates to payload.find', async () => {
      const frogbot = await setup();
      await frogbot.find({ collection: 'posts' as any, overrideAccess: true });
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      expect(payload.find).toHaveBeenCalled();
    });
  });

  describe('queue', () => {
    it.each([true, false, undefined])(
      'forwards overrideAccess: %s to payload.jobs.queue as given',
      async (overrideAccess) => {
        const frogbot = await setup();
        await frogbot.queue({ task: 'sync', queue: 'syncs', input: { id: 1 }, overrideAccess });
        const payloadMod = await import('payload');
        const payload = (
          payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
        ).__getMockPayload();

        expect(payload.jobs.queue).toHaveBeenCalledExactlyOnceWith({
          task: 'sync',
          queue: 'syncs',
          input: { id: 1 },
          overrideAccess,
        });
      },
    );

    it('omits overrideAccess when the caller does', async () => {
      const frogbot = await setup();
      await frogbot.queue({ task: 'sync', queue: 'syncs', input: { id: 1 } });
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      expect(payload.jobs.queue.mock.calls[0]?.[0]).not.toHaveProperty('overrideAccess');
    });
  });

  describe('handleRequest', () => {
    it('delegates to handleEndpoints', async () => {
      const frogbot = await setup();
      const request = new Request('http://localhost:3000/api/posts');
      const response = await frogbot.handleRequest(request);

      expect(response).toBeInstanceOf(Response);
    });
  });

  describe('Gateway HTTP adapter', () => {
    function allowOnly(models: string[]) {
      return ({ model }: { model: string }) => {
        if (models.includes(model)) return true;

        throw Object.assign(new Error(`Model '${model}' is not allowed`), {
          status: 403,
          code: 'model_not_allowed',
        });
      };
    }

    async function setupGateway(
      access: Partial<NonNullable<FrogBotSanitizedConfig['ai']>['access']>,
    ) {
      const config = withAI(makeConfig());
      Object.assign(config.ai!.access, access);
      const frogbot = new FrogBot();
      await frogbot.init({ config, disableOnInit: true });
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      payload.auth.mockResolvedValue({ user: { id: 'user-1' }, permissions: {} });
      const handler = vi.fn((request: Request) =>
        Response.json({ path: new URL(request.url).pathname }),
      );

      frogbot.gateway!.handler = handler;

      return { frogbot, handler };
    }

    it('authenticates, strips the mount prefix, and forwards req in the hook context', async () => {
      const config = withAI(makeConfig());
      const frogbot = new FrogBot();
      await frogbot.init({ config, disableOnInit: true });
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      payload.auth.mockResolvedValue({
        user: { id: 'user-1' },
        permissions: {},
      });

      const handler = vi.fn((request: Request, _opts?: { context?: Record<string, unknown> }) =>
        Response.json({ path: new URL(request.url).pathname }),
      );

      frogbot.gateway!.handler = handler;

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', {
          method: 'POST',
          headers: { authorization: 'Bearer token' },
          body: '{}',
        }),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ path: '/v1/chat/completions' });
      expect(handler).toHaveBeenCalledOnce();

      const [forwarded, opts] = handler.mock.calls[0];

      expect(new URL(forwarded.url).pathname).toBe('/v1/chat/completions');
      expect(opts).toMatchObject({
        context: { req: expect.objectContaining({ user: { id: 'user-1' } }) },
      });
    });

    it('returns 401 when unauthenticated', async () => {
      const config = withAI(makeConfig());
      const frogbot = new FrogBot();
      await frogbot.init({ config, disableOnInit: true });
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      payload.auth.mockResolvedValue({ user: null, permissions: {} });
      const handler = vi.fn();
      frogbot.gateway!.handler = handler;

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', { method: 'POST', body: '{}' }),
      );

      const messages = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/messages', { method: 'POST', body: '{}' }),
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: {
          message: 'Unauthorized',
          type: 'authentication_error',
          code: 'invalid_api_key',
          param: null,
        },
      });
      expect(messages.status).toBe(401);
      expect(await messages.json()).toEqual({
        type: 'error',
        error: { type: 'authentication_error', message: 'Unauthorized', param: null },
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it('returns 403 when generate access is denied', async () => {
      const { frogbot, handler } = await setupGateway({ generate: () => false });

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', { method: 'POST', body: '{}' }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: {
          message: 'Access denied for AI generate.',
          type: 'permission_error',
          code: 'ai.access-denied',
          param: null,
        },
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it.each([
      '/chat/completions',
      '/messages',
      '/messages/count_tokens',
      '/responses',
      '/images/generations',
      '/audio/speech',
      '/videos/generations',
      '/embeddings',
      '/audio/transcriptions',
      '/rerank',
      '/evaluate',
    ])('refuses %s when every AI access rule says no', async (route) => {
      const denied = () => false;
      const { frogbot, handler } = await setupGateway({
        embed: denied,
        evaluate: denied,
        generate: denied,
        rerank: denied,
        transcribe: denied,
      });

      const response = await createGatewayHandler(frogbot)(
        new Request(`http://localhost/api/v1${route}`, { method: 'POST', body: '{}' }),
      );

      expect(response.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it('renders a coded error from an access rule with its own status', async () => {
      const { frogbot, handler } = await setupGateway({
        generate: () => {
          throw Object.assign(new Error('Custom denial'), { status: 403, code: 'custom' });
        },
      });

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', { method: 'POST', body: '{}' }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: { message: 'Custom denial', type: 'permission_error', code: 'custom', param: null },
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it('uses transcribe access for audio transcriptions', async () => {
      const { frogbot, handler } = await setupGateway({
        generate: () => true,
        transcribe: () => false,
      });

      const body = new FormData();

      body.set('model', 'openai/whisper-1');
      body.set('file', new Blob(['audio']), 'audio.wav');

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/audio/transcriptions', { method: 'POST', body }),
      );

      expect(response.status).toBe(403);
      expect(handler).not.toHaveBeenCalled();
    });

    it('enforces the multipart transcription model', async () => {
      const transcribe = vi.fn(allowOnly(['openai/whisper-1']));
      const { frogbot, handler } = await setupGateway({ transcribe });

      const body = new FormData();
      body.set('model', 'openai/gpt-4o-transcribe');
      body.set('file', new Blob(['audio']), 'audio.wav');

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/audio/transcriptions', { method: 'POST', body }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: {
          message: "Model 'openai/gpt-4o-transcribe' is not allowed",
          type: 'permission_error',
          code: 'model_not_allowed',
          param: null,
        },
      });
      expect(transcribe).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'openai/gpt-4o-transcribe' }),
      );
      expect(handler).not.toHaveBeenCalled();
    });

    it('accepts the transcription model the manifest advertises for a router', async () => {
      const { frogbot, handler } = await setupGateway({
        transcribe: allowOnly(['openai/gpt-4o-transcribe']),
      });

      const user = { id: 'user-1' };

      Object.assign(frogbot.config.ai!, {
        routers: { stt: { model: 'openai/gpt-4o-transcribe' } },
        transcriptionModel: 'stt',
      });

      vi.spyOn(frogbot, 'find').mockResolvedValue({ docs: [] } as never);

      const manifestResponse = await buildManifestEndpoint().handler({
        frogbot,
        user,
      } as unknown as FrogBotRequest);

      const { ai } = await manifestResponse.json();

      const body = new FormData();

      body.set('model', ai.transcribe.model);
      body.set('file', new Blob(['audio']), 'audio.wav');

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/audio/transcriptions', { method: 'POST', body }),
      );

      expect(ai.transcribe).toEqual({ model: 'openai/gpt-4o-transcribe', stream: false });
      expect(response.status).toBe(200);
      expect(handler).toHaveBeenCalledOnce();
    });

    it('accepts the speech model the manifest advertises, with no voice', async () => {
      const generate = vi.fn(allowOnly(['groq/canopylabs/orpheus-v1-english']));
      const { frogbot, handler } = await setupGateway({ generate });

      Object.assign(frogbot.config.ai!, {
        routers: { tts: { model: 'groq/canopylabs/orpheus-v1-english' } },
        speechModel: 'tts',
      });

      vi.spyOn(frogbot, 'find').mockResolvedValue({ docs: [] } as never);

      const manifestResponse = await buildManifestEndpoint().handler({
        frogbot,
        user: { id: 'user-1' },
      } as unknown as FrogBotRequest);

      const { ai } = await manifestResponse.json();

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/audio/speech', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: ai.speak.model, input: 'Hello' }),
        }),
      );

      expect(ai.speak).toEqual({ model: 'groq/canopylabs/orpheus-v1-english' });
      expect(response.status).toBe(200);
      expect(handler).toHaveBeenCalledOnce();
      expect(new URL(handler.mock.calls[0][0].url).pathname).toBe('/v1/audio/speech');
    });

    it('authorizes a router by its raw JSON target', async () => {
      const generate = vi.fn(allowOnly(['fast']));
      const { frogbot, handler } = await setupGateway({ generate });

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'fast', messages: [] }),
        }),
      );

      expect(response.status).toBe(200);
      expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: 'fast' }));
      expect(handler).toHaveBeenCalledOnce();
    });

    it('rejects an unparseable model-bearing request without forwarding it', async () => {
      const generate = vi.fn(() => true);
      const { frogbot, handler } = await setupGateway({ generate });

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', {
          method: 'POST',
          body: 'not-json',
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: {
          message: 'Invalid request body.',
          type: 'invalid_request_error',
          code: 'invalid_request_body',
          param: null,
        },
      });
      expect(generate).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    });

    it('forwards when method access is allowed', async () => {
      const generate = vi.fn(() => true);
      const { frogbot, handler } = await setupGateway({ generate });

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/chat/completions', { method: 'POST', body: '{}' }),
      );

      expect(response.status).toBe(200);
      expect(generate).toHaveBeenCalledOnce();
      expect(handler).toHaveBeenCalledOnce();
      expect(new URL(handler.mock.calls[0][0].url).pathname).toBe('/v1/chat/completions');
    });

    it('filters model discovery by access', async () => {
      const generate = vi.fn(({ model }: { model: string }) => model === 'openai/gpt-6.1-sol');
      const { frogbot, handler } = await setupGateway({ generate });

      handler.mockImplementation(() =>
        Response.json({
          object: 'list',
          data: [{ id: 'openai/gpt-6.1-sol' }, { id: 'openai/gpt-6-sol' }],
        }),
      );

      const response = await createGatewayHandler(frogbot)(
        new Request('http://localhost/api/v1/models'),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        object: 'list',
        data: [{ id: 'openai/gpt-6.1-sol' }],
      });
      expect(generate).toHaveBeenCalledTimes(2);
      expect(new URL(handler.mock.calls[0][0].url).pathname).toBe('/v1/models');
    });
  });

  describe('utilities', () => {
    it('creates requests with top-level FrogBot only', async () => {
      const frogbot = await setup();
      const request = await frogbot.createRequest();

      expect(request.frogbot).toBe(frogbot);
      expect((request as unknown as { payload: object }).payload).not.toHaveProperty('frogbot');
    });

    it('encrypt/decrypt work', async () => {
      const frogbot = await setup();

      expect(frogbot.encrypt('hello')).toBe('enc_hello');
      expect(frogbot.decrypt('enc_hello')).toBe('hello');
    });

    it('getAdminURL/getAPIURL work', async () => {
      const frogbot = await setup();

      expect(frogbot.getAdminURL()).toBe('http://localhost:3000/admin');
      expect(frogbot.getAPIURL()).toBe('http://localhost:3000/api');
    });
  });

  describe('destroy', () => {
    it('delegates to payload.destroy', async () => {
      const frogbot = await setup();
      await frogbot.destroy();
      const payloadMod = await import('payload');
      const payload = (
        payloadMod as unknown as { __getMockPayload: () => ReturnType<typeof createMockPayload> }
      ).__getMockPayload();

      expect(payload.destroy).toHaveBeenCalled();
    });
  });

  describe('adapters', () => {
    it('db is accessible via getter', async () => {
      const frogbot = await setup();

      expect(frogbot.db).toBeDefined();
    });

    it('kv is accessible via getter', async () => {
      const frogbot = await setup();

      expect(frogbot.kv).toBeDefined();
    });

    it('email is accessible via getter', async () => {
      const frogbot = await setup();

      expect(frogbot.email).toBeDefined();
    });
  });
});
