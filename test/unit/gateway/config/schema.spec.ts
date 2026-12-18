import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  defineConfig,
  parseGatewayConfig,
} from '../../../../packages/gateway/src/config/schema.js';
import { ConfigError } from '../../../../packages/gateway/src/errors/gatewayError.js';
import { providerMap } from './fixtures.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('parseGatewayConfig — provider credentials', () => {
  it('accepts an omitted API key when the provider credential env var is set', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-env');

    expect(parseGatewayConfig(JSON.parse('{"providers":{"openai":{}}}'))).toEqual({
      providers: { openai: {} },
    });
  });

  it('accepts an undefined API key when the provider credential env var is set', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-env');

    expect(
      parseGatewayConfig({ providers: providerMap({ openai: { apiKey: undefined } }) }),
    ).toEqual({
      providers: { openai: { apiKey: undefined } },
    });
  });

  it('names the config key and provider-defined env var when credentials are omitted', () => {
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', undefined);

    expect(() => parseGatewayConfig(JSON.parse('{"providers":{"google":{}}}'))).toThrow(
      /providers\.google\.apiKey.*GOOGLE_GENERATIVE_AI_API_KEY/,
    );
  });

  it.each([
    ['', 'empty'],
    ['   ', 'whitespace'],
  ])('rejects an %s explicit API key even when the env fallback exists', (apiKey) => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-env');

    expect(() => parseGatewayConfig({ providers: providerMap({ openai: { apiKey } }) })).toThrow(
      'providers.openai.apiKey must be a non-empty string',
    );
  });

  it('rejects an empty credential env var', () => {
    vi.stubEnv('OPENAI_API_KEY', '');

    expect(() => parseGatewayConfig(JSON.parse('{"providers":{"openai":{}}}'))).toThrow(
      /providers\.openai\.apiKey.*OPENAI_API_KEY/,
    );
  });

  it('uses Replicate apiToken and its provider-defined env var', () => {
    vi.stubEnv('REPLICATE_API_TOKEN', 'r8-env');

    expect(parseGatewayConfig(JSON.parse('{"providers":{"replicate":{}}}'))).toEqual({
      providers: { replicate: {} },
    });
  });

  it('validates each credential shape against its corresponding provider env var', () => {
    vi.stubEnv('KLINGAI_API_KEY', undefined);
    vi.stubEnv('KLINGAI_ACCESS_KEY', 'access-env');
    vi.stubEnv('KLINGAI_SECRET_KEY', undefined);

    expect(() => parseGatewayConfig(JSON.parse('{"providers":{"klingai":{}}}'))).toThrow(
      /providers\.klingai\.secretKey.*KLINGAI_SECRET_KEY/,
    );
  });

  it('accepts a Kling AI apiKey without accessKey and secretKey', () => {
    vi.stubEnv('KLINGAI_API_KEY', undefined);
    vi.stubEnv('KLINGAI_ACCESS_KEY', undefined);
    vi.stubEnv('KLINGAI_SECRET_KEY', undefined);

    const config = parseGatewayConfig({
      providers: providerMap({ klingai: { apiKey: 'kling-key' } }),
    });

    expect(config.providers.klingai).toEqual({ apiKey: 'kling-key' });
  });

  it('accepts KLINGAI_API_KEY without accessKey and secretKey', () => {
    vi.stubEnv('KLINGAI_API_KEY', 'kling-env');
    vi.stubEnv('KLINGAI_ACCESS_KEY', undefined);
    vi.stubEnv('KLINGAI_SECRET_KEY', undefined);

    const config = parseGatewayConfig(JSON.parse('{"providers":{"klingai":{}}}'));

    expect(config.providers.klingai).toEqual({});
  });

  it('names every accepted Kling AI credential form when none is set', () => {
    vi.stubEnv('KLINGAI_API_KEY', undefined);
    vi.stubEnv('KLINGAI_ACCESS_KEY', undefined);
    vi.stubEnv('KLINGAI_SECRET_KEY', undefined);

    expect(() => parseGatewayConfig(JSON.parse('{"providers":{"klingai":{}}}'))).toThrow(
      'providers.klingai credentials are missing: set providers.klingai.apiKey or KLINGAI_API_KEY, or set providers.klingai.accessKey or KLINGAI_ACCESS_KEY and providers.klingai.secretKey or KLINGAI_SECRET_KEY',
    );
  });

  it('accepts an Anthropic authToken without an API key', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);

    const config = parseGatewayConfig({
      providers: providerMap({ anthropic: { authToken: 'token' } }),
    });

    expect(config.providers.anthropic).toEqual({ authToken: 'token' });
  });

  it('rejects an empty Anthropic authToken', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');

    expect(() =>
      parseGatewayConfig({ providers: providerMap({ anthropic: { authToken: ' ' } }) }),
    ).toThrow('providers.anthropic.authToken must be a non-empty string');
  });

  it('does not require static credentials for providers without requiredKeys', () => {
    expect(parseGatewayConfig({ providers: providerMap({ bedrock: {} }) })).toEqual({
      providers: { bedrock: {} },
    });
  });

  it('does not apply built-in credential rules to custom providers', () => {
    expect(
      parseGatewayConfig({ providers: { internal: { baseURL: 'https://models.test/v1' } } }),
    ).toEqual({ providers: { internal: { baseURL: 'https://models.test/v1' } } });
  });

  it('accepts an entry with credential and no key, since each call can bring its own', () => {
    vi.stubEnv('OPENAI_API_KEY', undefined);
    const credential = () => undefined;

    expect(parseGatewayConfig({ providers: providerMap({ openai: { credential } }) })).toEqual({
      providers: { openai: { credential } },
    });
  });

  it('still rejects an empty key on an entry with credential', () => {
    expect(() =>
      parseGatewayConfig({
        providers: providerMap({ openai: { apiKey: ' ', credential: () => undefined } }),
      }),
    ).toThrow('providers.openai.apiKey must be a non-empty string');
  });

  it('rejects a credential that is not a function', () => {
    expect(() =>
      parseGatewayConfig(JSON.parse('{"providers":{"openai":{"apiKey":"sk","credential":"x"}}}')),
    ).toThrow('providers.openai.credential must be a function');
  });
});

describe('parseGatewayConfig — openai-compatible providers', () => {
  it('accepts an unknown key as an openai-compatible provider', () => {
    const result = parseGatewayConfig({
      providers: { ollama: { baseURL: 'http://localhost:11434/v1' } },
    });

    expect(result.providers.ollama).toEqual({ baseURL: 'http://localhost:11434/v1' });
  });

  it('accepts an openai-compatible provider alongside a built-in', () => {
    const result = parseGatewayConfig({
      providers: providerMap({
        openai: { apiKey: 'sk-test' },
        ollama: { baseURL: 'http://localhost:11434/v1' },
      }),
    });

    expect(result.providers.ollama).toBeDefined();
    expect(result.providers.openai).toBeDefined();
  });

  it('rejects an unknown key missing baseURL', () => {
    expect(() => parseGatewayConfig({ providers: { ollama: { apiKey: 'x' } as never } })).toThrow(
      ConfigError,
    );
  });

  it('rejects an unknown key with empty baseURL', () => {
    expect(() => parseGatewayConfig({ providers: { ollama: { baseURL: '' } } })).toThrow(
      ConfigError,
    );
  });

  it('rejects an unknown key whose name contains "/"', () => {
    expect(() => parseGatewayConfig({ providers: { 'a/b': { baseURL: 'https://x/v1' } } })).toThrow(
      ConfigError,
    );
  });

  it('rejects when providers is empty', () => {
    expect(() => parseGatewayConfig({ providers: {} })).toThrow(ConfigError);
  });
});

describe('parseGatewayConfig — model allowlists', () => {
  it('accepts catalogued built-in models', () => {
    expect(
      parseGatewayConfig({
        providers: providerMap({ openai: { apiKey: 'sk-test', models: ['gpt-6-sol'] } }),
      }).providers.openai,
    ).toEqual({ apiKey: 'sk-test', models: ['gpt-6-sol'] });
  });

  it('rejects unknown built-in models', () => {
    expect(() =>
      parseGatewayConfig({
        providers: providerMap({ openai: { apiKey: 'sk-test', models: ['not-a-real-model'] } }),
      }),
    ).toThrow('providers.openai.models contains unknown model: not-a-real-model');
  });

  it('accepts deprecated built-in models listed by name', () => {
    expect(
      parseGatewayConfig({
        providers: providerMap({
          bedrock: { models: ['zai.glm-5', 'mistral.ministral-3-8b-instruct'] },
        }),
      }).providers.bedrock,
    ).toEqual({ models: ['zai.glm-5', 'mistral.ministral-3-8b-instruct'] });
  });

  it('reports every unknown built-in model', () => {
    const parse = () =>
      parseGatewayConfig({
        providers: providerMap({ bedrock: { models: ['zai.glm-6', 'mistral.ministral-3-9b'] } }),
      });

    expect(parse).toThrow('providers.bedrock.models contains unknown model: zai.glm-6');
    expect(parse).toThrow(
      'providers.bedrock.models contains unknown model: mistral.ministral-3-9b',
    );
  });

  it('does not reinterpret custom provider config as a built-in allowlist', () => {
    expect(
      parseGatewayConfig({
        providers: { internal: { baseURL: 'https://models.test/v1' } },
      }).providers.internal,
    ).toEqual({ baseURL: 'https://models.test/v1' });
  });
});

describe('parseGatewayConfig — catalog', () => {
  it('rejects a catalog that is not a Map', () => {
    expect(() =>
      parseGatewayConfig(
        JSON.parse(
          '{"providers":{"openai":{"apiKey":"sk-test"}},"catalog":{"openai/gpt-6-sol":{}}}',
        ),
      ),
    ).toThrow('catalog must be a Map of model IDs to catalog entries');
  });
});

describe('defineConfig — per-key provider typing', () => {
  it('accepts an optional environment API key', () => {
    const config = defineConfig({
      providers: { openai: { apiKey: process.env.OPENAI_API_KEY } },
    });

    expect(config.providers.openai).toEqual({ apiKey: process.env.OPENAI_API_KEY });
  });

  it('accepts an omitted provider API key', () => {
    expect(defineConfig({ providers: { openai: {} } }).providers.openai).toEqual({});
  });

  it('accepts a known provider config and an unknown openai-compatible key', () => {
    const config = defineConfig({
      providers: {
        openai: { apiKey: 'sk-test' },
        ollama: { baseURL: 'http://localhost:11434/v1' },
      },
    });

    expect(config.providers.ollama).toEqual({ baseURL: 'http://localhost:11434/v1' });
  });
});
