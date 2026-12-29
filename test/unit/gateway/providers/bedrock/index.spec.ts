import { afterEach, assert, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const { createAmazonBedrock, standardLanguageModel } = vi.hoisted(() => ({
  createAmazonBedrock: vi.fn(),
  standardLanguageModel: vi.fn((modelId: string) => `standard:${modelId}`),
}));

const { createBedrockMantle, mantleChat, mantleResponses } = vi.hoisted(() => ({
  createBedrockMantle: vi.fn(),
  mantleChat: vi.fn((modelId: string) => `chat:${modelId}`),
  mantleResponses: vi.fn((modelId: string) => `responses:${modelId}`),
}));

const { chain, fromNodeProviderChain } = vi.hoisted(() => ({
  chain: vi.fn(() => Promise.resolve({ accessKeyId: 'AKID', secretAccessKey: 'secret' })),
  fromNodeProviderChain: vi.fn(),
}));

vi.mock('@ai-sdk/amazon-bedrock', () => ({ createAmazonBedrock }));
vi.mock('@ai-sdk/amazon-bedrock/mantle', () => ({ createBedrockMantle }));
vi.mock('@aws-sdk/credential-providers', () => ({ fromNodeProviderChain }));

import { bedrockProvider } from '../../../../../packages/gateway/src/providers/bedrock/index.js';
import { DEFAULT_MODEL_CATALOG } from '../../../../../packages/gateway/src/providers/catalog.data.js';
import { testEnv } from '../../config/fixtures.js';

describe('bedrockProvider.fromEnv', () => {
  it('returns undefined when no AWS credentials are present', () => {
    const result = bedrockProvider.fromEnv(testEnv());

    expect(result).toBeUndefined();
  });

  it('returns bearer token config when AWS_BEARER_TOKEN_BEDROCK is set', () => {
    const result = bedrockProvider.fromEnv(
      testEnv({
        AWS_BEARER_TOKEN_BEDROCK: 'token-123',
      }),
    );

    expect(result).toEqual({
      apiKey: 'token-123',
      region: 'us-east-1',
    });
  });

  it('respects AWS_REGION in bearer token mode', () => {
    const result = bedrockProvider.fromEnv(
      testEnv({
        AWS_BEARER_TOKEN_BEDROCK: 'token-123',
        AWS_REGION: 'eu-west-1',
      }),
    );

    expect(result).toEqual({
      apiKey: 'token-123',
      region: 'eu-west-1',
    });
  });

  it('returns SigV4 config when all three core credentials are set', () => {
    const result = bedrockProvider.fromEnv(
      testEnv({
        AWS_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
        AWS_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        AWS_REGION: 'us-west-2',
      }),
    );

    expect(result).toEqual({
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-west-2',
    });
  });

  it('includes sessionToken when AWS_SESSION_TOKEN is set', () => {
    const result = bedrockProvider.fromEnv(
      testEnv({
        AWS_ACCESS_KEY_ID: 'AKID',
        AWS_SECRET_ACCESS_KEY: 'secret',
        AWS_REGION: 'us-east-1',
        AWS_SESSION_TOKEN: 'session-token',
      }),
    );

    expect(result).toEqual({
      accessKeyId: 'AKID',
      secretAccessKey: 'secret',
      region: 'us-east-1',
      sessionToken: 'session-token',
    });
  });

  it('returns undefined when secret key is missing (partial SigV4 skips — G41)', () => {
    expect(
      bedrockProvider.fromEnv(
        testEnv({
          AWS_ACCESS_KEY_ID: 'AKID',
          AWS_REGION: 'us-east-1',
        }),
      ),
    ).toBeUndefined();
  });

  it('bearer token takes priority over SigV4 when both are set', () => {
    const result = bedrockProvider.fromEnv(
      testEnv({
        AWS_BEARER_TOKEN_BEDROCK: 'token-123',
        AWS_ACCESS_KEY_ID: 'AKID',
        AWS_SECRET_ACCESS_KEY: 'secret',
        AWS_REGION: 'us-east-1',
      }),
    );

    expect(result).toEqual({
      apiKey: 'token-123',
      region: 'us-east-1',
    });
  });

  it('returns chain-backed config for an AWS profile', () => {
    expect(bedrockProvider.fromEnv(testEnv({ AWS_PROFILE: 'dev' }))).toEqual({
      region: 'us-east-1',
    });
  });

  it('returns chain-backed config for web identity', () => {
    expect(
      bedrockProvider.fromEnv(
        testEnv({
          AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/test',
          AWS_WEB_IDENTITY_TOKEN_FILE: '/tmp/token',
          AWS_REGION: 'us-west-2',
        }),
      ),
    ).toEqual({ region: 'us-west-2' });
  });

  it('returns undefined for partial web identity configuration', () => {
    expect(
      bedrockProvider.fromEnv(testEnv({ AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/test' })),
    ).toBeUndefined();
  });
});

describe('bedrockProvider.build', () => {
  beforeEach(() => {
    createAmazonBedrock.mockReset();
    createAmazonBedrock.mockReturnValue({ languageModel: standardLanguageModel });
    createBedrockMantle.mockReset();
    createBedrockMantle.mockReturnValue({ chat: mantleChat, responses: mantleResponses });
    standardLanguageModel.mockClear();
    mantleChat.mockClear();
    mantleResponses.mockClear();
    chain.mockClear();
    fromNodeProviderChain.mockReset();
    fromNodeProviderChain.mockReturnValue(chain);

    for (const name of [
      'AWS_BEARER_TOKEN_BEDROCK',
      'AWS_ACCESS_KEY_ID',
      'AWS_SECRET_ACCESS_KEY',
      'AWS_PROFILE',
      'AWS_ROLE_ARN',
      'AWS_WEB_IDENTITY_TOKEN_FILE',
    ]) {
      vi.stubEnv(name, '');
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('preserves explicit SigV4 environment credentials', () => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKID');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'secret');
    const config = { region: 'us-east-1' };

    bedrockProvider.build(config);

    expect(createAmazonBedrock).toHaveBeenCalledWith(config);
  });

  it('preserves bearer token authentication', () => {
    const config = { apiKey: 'token-123', region: 'us-east-1' };

    bedrockProvider.build(config);

    expect(createAmazonBedrock).toHaveBeenCalledWith(config);
  });

  it('forwards a configured credential provider by reference', () => {
    const credentialProvider = vi.fn();
    const config = { region: 'us-east-1', credentialProvider };

    bedrockProvider.build(config);

    expect(createAmazonBedrock).toHaveBeenCalledWith(config);
    expect(createAmazonBedrock.mock.calls[0]?.[0]).toHaveProperty(
      'credentialProvider',
      credentialProvider,
    );
  });

  it('injects default-chain credentials for region-only configuration', async () => {
    bedrockProvider.build({ region: 'us-east-1' });

    const config = createAmazonBedrock.mock.calls[0]?.[0] as {
      credentialProvider: () => Promise<unknown>;
    };

    await config.credentialProvider();
    await config.credentialProvider();

    expect(fromNodeProviderChain).toHaveBeenCalledOnce();
    expect(chain).toHaveBeenCalledTimes(2);
  });

  it('routes catalogued Responses models through Mantle', () => {
    const provider = bedrockProvider.build({ apiKey: 'token-123', region: 'eu-west-1' });

    const result = provider.languageModel('openai.gpt-5.6-luna');

    expect(result).toBe('responses:openai.gpt-5.6-luna');
    expect(createBedrockMantle).toHaveBeenCalledWith({
      apiKey: 'token-123',
      region: 'eu-west-1',
      baseURL: 'https://bedrock-mantle.eu-west-1.api.aws/openai/v1',
    });
    expect(mantleResponses).toHaveBeenCalledWith('openai.gpt-5.6-luna');
    expect(standardLanguageModel).not.toHaveBeenCalled();
  });

  it.each([
    ['AWS_REGION', 'eu-west-1', 'eu-west-1'],
    ['us-east-1 without AWS_REGION', undefined, 'us-east-1'],
    ['us-east-1 when AWS_REGION is empty', '', 'us-east-1'],
  ])('uses %s for standard models when the settings name no region', (_from, env, region) => {
    vi.stubEnv('AWS_REGION', env);

    onTestFinished(() => {
      vi.unstubAllEnvs();
    });

    bedrockProvider.build({ apiKey: 'token-123' });

    expect(createAmazonBedrock).toHaveBeenCalledWith({ apiKey: 'token-123', region });
  });

  it('sends Mantle models to AWS_REGION when the settings name no region', () => {
    vi.stubEnv('AWS_REGION', 'eu-west-1');

    onTestFinished(() => {
      vi.unstubAllEnvs();
    });

    const provider = bedrockProvider.build({ apiKey: 'token-123' });

    provider.languageModel('openai.gpt-5.6-luna');

    expect(createBedrockMantle).toHaveBeenCalledWith({
      apiKey: 'token-123',
      baseURL: 'https://bedrock-mantle.eu-west-1.api.aws/openai/v1',
    });
  });

  it('routes catalogued Chat models through Mantle', () => {
    const entry = DEFAULT_MODEL_CATALOG.get('bedrock/openai.gpt-5.6-luna');
    assert(entry, 'bedrock/openai.gpt-5.6-luna is in the default catalog');
    const original = entry.sdk;

    entry.sdk = {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/v1',
      shape: 'chat',
    };

    onTestFinished(() => {
      entry.sdk = original;
    });

    const provider = bedrockProvider.build({ apiKey: 'token-123', region: 'us-east-2' });

    expect(provider.languageModel('openai.gpt-5.6-luna')).toBe('chat:openai.gpt-5.6-luna');
    expect(mantleChat).toHaveBeenCalledWith('openai.gpt-5.6-luna');
  });

  it('keeps standard Bedrock models on the standard provider', () => {
    const provider = bedrockProvider.build({ apiKey: 'token-123', region: 'us-east-1' });

    expect(provider.languageModel('us.anthropic.claude-haiku-4-5-20251001-v1:0')).toBe(
      'standard:us.anthropic.claude-haiku-4-5-20251001-v1:0',
    );
    expect(createBedrockMantle).not.toHaveBeenCalled();
  });
});
