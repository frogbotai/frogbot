import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildGatewayConfig, createAIGateway } from '../../../../packages/frogbot/src/ai/init.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';
import type { Logger } from '../../../../packages/frogbot/src/frogbot.js';
import { definePiece } from '../../../../packages/frogbot/src/pieces/definePiece.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

type GatewayProviders = ReturnType<typeof buildGatewayConfig>['providers'];

function credentialOf(entry: GatewayProviders['openai'] | GatewayProviders['anthropic']) {
  if (!entry || !('credential' in entry) || !entry.credential) {
    throw new Error('Expected the provider to have a credential');
  }

  return entry.credential;
}

function makeAIConfig(providers: SanitizedAIConfig['providers']): SanitizedAIConfig {
  return {
    providers,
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
    usage: { slug: 'ai-usage' },
    _internal: { deploymentId: 'test' },
  };
}

describe('buildGatewayConfig', () => {
  it('passes ai.routers to the gateway as model aliases', () => {
    const config = buildGatewayConfig({
      ...makeAIConfig({ anthropic: true }),
      routers: { fast: { model: 'anthropic/claude-haiku-4-5' } },
    });

    expect(config.aliases).toEqual({ fast: 'anthropic/claude-haiku-4-5' });
  });

  it('maps true to the SDK environment fallback behind a call-time key check', () => {
    const config = buildGatewayConfig(makeAIConfig({ openai: true }));

    expect(config.providers).toEqual({ openai: { credential: expect.any(Function) } });
  });

  it('boots with no key and fails only the call, naming the env var', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');

    const credential = credentialOf(
      buildGatewayConfig(makeAIConfig({ openai: true })).providers.openai,
    );

    expect(() => createAIGateway(makeAIConfig({ openai: true }))).not.toThrow();
    expect(() => credential({}, { via: 'app' })).toThrow(
      'The openai provider has no API key. Set OPENAI_API_KEY in the environment, or set ai.providers.openai.apiKey in the FrogBot config.',
    );

    vi.stubEnv('OPENAI_API_KEY', 'sk-env');

    expect(await credential({}, { via: 'app' })).toBeUndefined();
  });

  it('passes matching built-in providers through under the same name', () => {
    const config = buildGatewayConfig(
      makeAIConfig({ openai: { apiKey: 'sk-1' }, anthropic: { apiKey: 'sk-2' } }),
    );

    expect(config.providers).toEqual({
      openai: { apiKey: 'sk-1' },
      anthropic: { apiKey: 'sk-2' },
    });
  });

  it('configures Bedrock', () => {
    const entry = { region: 'us-east-1', accessKeyId: 'ak', secretAccessKey: 'sk' };
    const config = buildGatewayConfig(makeAIConfig({ bedrock: entry }));

    expect(config.providers).toEqual({ bedrock: entry });
  });

  it('preserves built-in model allowlists', () => {
    const config = buildGatewayConfig(
      makeAIConfig({ openai: { apiKey: 'sk-1', models: ['gpt-6-sol'] } }),
    );

    expect(config.providers.openai).toEqual({ apiKey: 'sk-1', models: ['gpt-6-sol'] });
  });

  it('configures TypeSafe AI with explicit credentials and an evaluation-model allowlist', () => {
    const ai = makeAIConfig({ 'typesafe-ai': { apiKey: 'ts-test', models: ['jev'] } });
    const config = buildGatewayConfig(ai);
    const gateway = createAIGateway(ai);

    expect(config.providers['typesafe-ai']).toEqual({ apiKey: 'ts-test', models: ['jev'] });
    expect(gateway.evaluationModel('typesafe-ai/jev').modelId).toBe('jev-latest');
    expect(() => gateway.evaluationModel('typesafe-ai/jev-preview')).toThrow();
  });

  it('configures TypeSafe AI from its environment when enabled', () => {
    vi.stubEnv('TYPESAFE_AI_API_KEY', 'ts-env');

    const config = buildGatewayConfig(makeAIConfig({ 'typesafe-ai': true }));
    const gateway = createAIGateway(makeAIConfig({ 'typesafe-ai': true }));

    expect(config.providers['typesafe-ai']).toEqual({ credential: expect.any(Function) });
    expect(gateway.evaluationModel('typesafe-ai/jev').modelId).toBe('jev-latest');
  });

  it('preserves Bedrock model allowlists while renaming the provider', () => {
    const config = buildGatewayConfig(
      makeAIConfig({
        bedrock: { region: 'us-east-1', models: ['us.zai.glm-5.4'] },
      }),
    );

    expect(config.providers.bedrock).toEqual({
      region: 'us-east-1',
      models: ['us.zai.glm-5.4'],
    });
  });

  it('preserves xAI model allowlists', () => {
    const config = buildGatewayConfig(
      makeAIConfig({ xai: { apiKey: 'xai-key', models: ['grok-4.3'] } }),
    );

    expect(config.providers.xai).toEqual({ apiKey: 'xai-key', models: ['grok-4.3'] });
  });

  it('maps true Bedrock to ambient AWS config', () => {
    const config = buildGatewayConfig(makeAIConfig({ bedrock: true }));

    expect(config.providers).toEqual({ bedrock: {} });
  });

  it('maps a Bedrock credential provider unchanged', () => {
    const credentialProvider = () => Promise.resolve({ accessKeyId: 'ak', secretAccessKey: 'sk' });
    const entry = { region: 'us-east-1', credentialProvider };
    const config = buildGatewayConfig(makeAIConfig({ bedrock: entry }));

    expect(config.providers).toEqual({ bedrock: entry });
  });

  it('maps true Vertex to environment and ADC config', () => {
    const config = buildGatewayConfig(makeAIConfig({ vertex: true }));

    expect(config.providers).toEqual({ vertex: {} });
  });

  it('passes a Vertex entry through unchanged', () => {
    const entry = {
      project: 'example-project',
      location: 'global',
      googleAuthOptions: { keyFilename: '/secrets/sa.json' },
      anthropic: { location: 'us-east5' },
      models: ['gemini-3.8-flash' as const],
    };

    const config = buildGatewayConfig(makeAIConfig({ vertex: entry }));

    expect(config.providers).toEqual({ vertex: entry });
  });

  it('configures Together AI', () => {
    const config = buildGatewayConfig(makeAIConfig({ togetherai: { apiKey: 'sk-t' } }));

    expect(config.providers).toEqual({ togetherai: { apiKey: 'sk-t' } });
  });

  it('maps replicate apiKey → apiToken', () => {
    const config = buildGatewayConfig(makeAIConfig({ replicate: { apiKey: 'r8-key' } }));

    expect(config.providers).toEqual({ replicate: { apiToken: 'r8-key' } });
  });

  it('maps true Replicate to its environment fallback', () => {
    const config = buildGatewayConfig(makeAIConfig({ replicate: true }));

    expect(Object.hasOwn(config.providers.replicate!, 'apiToken')).toBe(false);
  });

  it('maps custom openai-compatible entries to providers', () => {
    const config = buildGatewayConfig(
      makeAIConfig({
        ollama: {
          type: 'openai-compatible',
          baseUrl: 'http://localhost:11434/v1',
          headers: { 'x-custom': '1' },
          models: [{ id: 'llama3', mode: 'chat' }],
        },
      }),
    );

    expect(config.providers).toEqual({
      ollama: {
        baseURL: 'http://localhost:11434/v1',
        headers: { 'x-custom': '1' },
      },
    });
  });

  it('skips undefined provider entries', () => {
    const config = buildGatewayConfig(makeAIConfig({ openai: { apiKey: 'sk' }, groq: undefined }));

    expect(Object.keys(config.providers)).toEqual(['openai']);
  });

  it.each(['', '   '])(
    'rejects a blank explicit API key even with the env key set: %j',
    (apiKey) => {
      vi.stubEnv('OPENAI_API_KEY', 'sk-env');

      expect(() => buildGatewayConfig(makeAIConfig({ openai: { apiKey } }))).toThrow(
        "[frogbot] Provider 'openai' requires a non-empty apiKey, or leave it out to use the OPENAI_API_KEY environment variable.",
      );
    },
  );

  it('reads the env key for a models allowlist without apiKey', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant');

    const config = buildGatewayConfig(
      makeAIConfig({ anthropic: { models: ['claude-opus-5-5', 'claude-sonnet-5-5'] } }),
    );

    expect(config.providers).toEqual({
      anthropic: {
        models: ['claude-opus-5-5', 'claude-sonnet-5-5'],
        credential: expect.any(Function),
      },
    });
  });

  it('reads the env token for replicate without apiKey', () => {
    vi.stubEnv('REPLICATE_API_TOKEN', 'r8-env');

    const config = buildGatewayConfig(makeAIConfig({ replicate: {} }));

    expect(config.providers).toEqual({ replicate: { credential: expect.any(Function) } });
  });

  it('boots without apiKey or the env key and fails only the call, as true does', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');

    const ai = makeAIConfig({ anthropic: { models: ['claude-opus-5-5'] } });
    const credential = credentialOf(buildGatewayConfig(ai).providers.anthropic);

    expect(() => createAIGateway(ai)).not.toThrow();
    expect(() => credential({}, { via: 'app' })).toThrow(
      'The anthropic provider has no API key. Set ANTHROPIC_API_KEY in the environment, or set ai.providers.anthropic.apiKey in the FrogBot config.',
    );

    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-env');

    expect(await credential({}, { via: 'app' })).toBeUndefined();
  });

  it('adds no env key check when an explicit apiKey is set', () => {
    const config = buildGatewayConfig(makeAIConfig({ openai: { apiKey: 'sk' } }));

    expect(config.providers).toEqual({ openai: { apiKey: 'sk' } });
  });

  it('forwards all five hook phases into the gateway', () => {
    const config = makeAIConfig({ openai: { apiKey: 'sk' } });

    config.hooks = {
      beforeOperation: [vi.fn()],
      beforeUpstream: [vi.fn()],
      afterUpstream: [vi.fn()],
      afterError: [vi.fn()],
      afterOperation: [vi.fn()],
    };

    const gatewayConfig = buildGatewayConfig(config);

    expect(gatewayConfig.hooks?.beforeOperation).toHaveLength(1);
    expect(gatewayConfig.hooks?.beforeUpstream).toHaveLength(1);
    expect(gatewayConfig.hooks?.afterUpstream).toHaveLength(1);
    expect(gatewayConfig.hooks?.afterError).toHaveLength(1);
    expect(gatewayConfig.hooks?.afterOperation).toHaveLength(2);
  });
});

function makeLogger(): Logger {
  return {
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
  };
}

describe('buildGatewayConfig with a linked provider', () => {
  const piece = definePiece({
    slug: 'openai',
    label: 'OpenAI',
    auth: z.object({ apiKey: z.string() }),
    client: ({ auth }: { auth: unknown }) => auth,
    provider: { name: 'openai', credential: () => ({}) },
    actions: [],
  })();

  it('gives the provider a credential and boots with no app key', () => {
    vi.stubEnv('OPENAI_API_KEY', undefined);
    const ai = { ...makeAIConfig({ openai: true }), linkedProviders: { openai: piece } };

    expect(buildGatewayConfig(ai).providers.openai).toEqual({ credential: expect.any(Function) });
    expect(() => createAIGateway(ai)).not.toThrow();
  });

  it('keeps an explicit app key and models alongside the credential', () => {
    const ai = {
      ...makeAIConfig({ openai: { apiKey: 'sk-app', models: ['gpt-6-sol'] } }),
      linkedProviders: { openai: piece },
    };

    expect(buildGatewayConfig(ai).providers.openai).toEqual({
      apiKey: 'sk-app',
      models: ['gpt-6-sol'],
      credential: expect.any(Function),
    });
  });
});

describe('createAIGateway', () => {
  it('preserves structured fields when gateway errors reach the host logger', async () => {
    const logger = makeLogger();
    const warn = logger.warn;
    const gw = createAIGateway(makeAIConfig({ openai: { apiKey: 'sk-test' } }), logger);

    const response = await gw.handler(
      new Request('http://localhost/v1/responses', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      }),
    );

    expect(response.status).toBe(400);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/v1/responses', status: 400 }),
      'request-error',
    );
  });

  it('logs an isolated in-process hook failure to the host logger, not the console', async () => {
    const logger = makeLogger();
    const consoleError = vi.spyOn(console, 'error');
    const config = makeAIConfig({ openai: { apiKey: 'sk-test' } });

    config.hooks.afterOperation = [
      () => {
        throw new Error('hook boom');
      },
    ];

    const gw = createAIGateway(config, logger);
    const op = gw.operation({ operation: 'chat.completions', model: 'openai/gpt-6-sol' });

    await op.finish();

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'chat.completions',
        requestId: op.requestId,
        error: expect.objectContaining({ message: 'hook boom' }),
      }),
      'hook-error',
    );
    expect(consoleError).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it('constructs with an omitted API key and the SDK environment fallback', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-env');
    const gw = createAIGateway(makeAIConfig({ openai: true }));

    expect(gw.chatModel('openai/gpt-6-sol').modelId).toBe('gpt-6-sol');
  });

  it('boots a gateway exposing per-modality resolvers and a handler', () => {
    const gw = createAIGateway(makeAIConfig({ openai: { apiKey: 'sk-test' } }));

    expect(typeof gw.handler).toBe('function');
    expect(typeof gw.chatModel).toBe('function');
    expect(typeof gw.embedModel).toBe('function');
    expect(typeof gw.imageModel).toBe('function');
    expect(typeof gw.videoModel).toBe('function');
    expect(typeof gw.speechModel).toBe('function');
    expect(typeof gw.transcribeModel).toBe('function');
    expect(typeof gw.rerankModel).toBe('function');
  });

  it('resolves an in-process chat model for a configured provider', () => {
    const gw = createAIGateway(makeAIConfig({ openai: { apiKey: 'sk-test' } }));
    const model = gw.chatModel('openai/gpt-6-sol');

    expect(model.modelId).toBe('gpt-6-sol');
  });

  it('resolves an in-process chat model for a custom provider', () => {
    const gw = createAIGateway(
      makeAIConfig({
        ollama: {
          type: 'openai-compatible',
          baseUrl: 'http://localhost:11434/v1',
          models: [{ id: 'llama3', mode: 'chat' }],
        },
      }),
    );

    const model = gw.chatModel('ollama/llama3');

    expect(model.modelId).toBe('llama3');
  });
});
