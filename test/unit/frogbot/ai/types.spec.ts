import { describe, expectTypeOf, it } from 'vitest';

import type {
  AIConfig,
  BedrockProviderEntry,
  ModelId,
  ProviderConfig,
  VertexProviderEntry,
} from '../../../../packages/frogbot/src/ai/types.js';

describe('AI config types', () => {
  it('accepts ambient or explicit Bedrock credentials', () => {
    expectTypeOf<true>().toMatchTypeOf<ProviderConfig['bedrock']>();
    expectTypeOf<{ apiKey: string }>().not.toMatchTypeOf<ProviderConfig['bedrock']>();
    expectTypeOf<{ region: string }>().toMatchTypeOf<BedrockProviderEntry>();
    expectTypeOf<{
      accessKeyId: string;
      secretAccessKey: string;
      sessionToken?: string;
    }>().toMatchTypeOf<BedrockProviderEntry>();

    const credentialProviderEntry: BedrockProviderEntry = {
      credentialProvider: () => Promise.resolve({ accessKeyId: 'ak', secretAccessKey: 'sk' }),
    };

    expectTypeOf(credentialProviderEntry).toMatchTypeOf<BedrockProviderEntry>();
    expectTypeOf<{
      credentialProvider: () => Promise<{ accessKeyId: string; secretAccessKey: string }>;
      accessKeyId: string;
      secretAccessKey: string;
    }>().not.toMatchTypeOf<BedrockProviderEntry>();
  });

  it('accepts Vertex from the environment or with a project and location', () => {
    expectTypeOf<true>().toMatchTypeOf<ProviderConfig['vertex']>();

    const reproduction: AIConfig = {
      defaultModel: 'vertex/gemini-3.5-flash',
      providers: { vertex: { project: 'example-project', location: 'global' } },
    };

    const full: VertexProviderEntry = {
      project: 'example-project',
      location: 'global',
      googleAuthOptions: { keyFilename: '/secrets/sa.json' },
      anthropic: { location: 'us-east5' },
      models: ['gemini-3.8-flash', 'claude-sonnet-4-6'],
    };

    expectTypeOf(reproduction.providers.vertex).toMatchTypeOf<ProviderConfig['vertex']>();
    expectTypeOf(full).toMatchTypeOf<ProviderConfig['vertex']>();
    expectTypeOf<'vertex/claude-sonnet-4-6'>().toMatchTypeOf<ModelId>();
  });

  it('rejects incomplete or key-based Vertex entries', () => {
    const entries: ProviderConfig['vertex'][] = [
      // @ts-expect-error a Vertex entry needs a project
      { location: 'global' },
      // @ts-expect-error a Vertex entry needs a location
      { project: 'example-project' },
      // @ts-expect-error Vertex uses Google credentials, not an API key
      { project: 'example-project', location: 'global', apiKey: 'key' },
      // @ts-expect-error a Vertex model must be in the vertex catalog
      { project: 'example-project', location: 'global', models: ['gpt-6-sol'] },
      // @ts-expect-error Vertex Claude models have no @default suffix
      { project: 'example-project', location: 'global', models: ['claude-sonnet-4-6@default'] },
      // @ts-expect-error googleAuthOptions are google-auth-library options
      { project: 'example-project', location: 'global', googleAuthOptions: { keyFilename: 1 } },
    ];

    expectTypeOf(entries).toBeArray();
  });
});
