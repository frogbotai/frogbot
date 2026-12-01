import { describe, expectTypeOf, it } from 'vitest';

import type { AgentConfig, AgentModelId } from '../../../../packages/frogbot/src/agents/types.js';
import type { CatalogModelId } from '../../../../packages/frogbot/src/ai/generated.js';
import type {
  AIConfig,
  BaseAIOpts,
  BedrockProviderEntry,
  BuiltInProviderEntry,
  ModelId,
  ProviderConfig,
  VertexProviderEntry,
} from '../../../../packages/frogbot/src/ai/types.js';
import type { FrogBotTypes } from '../../../../packages/frogbot/src/types/generated.js';

describe('AI config types', () => {
  it('accepts true or an explicit apiKey for built-in providers', () => {
    expectTypeOf<true>().toMatchTypeOf<ProviderConfig['openai']>();
    expectTypeOf<Record<string, never>>().toMatchTypeOf<ProviderConfig['openai']>();
    expectTypeOf({ apiKey: process.env.TEST_KEY }).toMatchTypeOf<ProviderConfig['openai']>();
    expectTypeOf<{ apiKey: string | undefined }>().toMatchTypeOf<BuiltInProviderEntry>();
    expectTypeOf<false>().not.toMatchTypeOf<ProviderConfig['openai']>();
  });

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

  it('uses the catalog as the pre-generation agent model fallback', () => {
    expectTypeOf<FrogBotTypes['models']>().toEqualTypeOf<CatalogModelId>();
    expectTypeOf<ModelId>().toEqualTypeOf<CatalogModelId>();
    expectTypeOf<NonNullable<AIConfig['defaultModel']>>().toEqualTypeOf<ModelId>();
    expectTypeOf<'openai/gpt-6-sol'>().toMatchTypeOf<AgentModelId>();
    expectTypeOf<'bedrock/us.anthropic.claude-sonnet-4-6'>().toMatchTypeOf<ModelId>();
    expectTypeOf<'anthropic/claude-haiku-4-5'>().toMatchTypeOf<AgentConfig['model']>();
  });

  it('rejects arbitrary model strings', () => {
    expectTypeOf<'internal/chat-v2'>().not.toMatchTypeOf<AgentModelId>();
    expectTypeOf<'future/model'>().not.toMatchTypeOf<AgentConfig['model']>();
    expectTypeOf<'future/model'>().not.toMatchTypeOf<ModelId>();
    expectTypeOf<ModelId>().toEqualTypeOf<BaseAIOpts['model']>();
  });
});
