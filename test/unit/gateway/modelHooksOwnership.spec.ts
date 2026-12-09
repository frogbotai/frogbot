import type { LanguageModelV4Prompt, SharedV4ProviderOptions } from '@ai-sdk/provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withLanguageModelHooks } from '../../../packages/gateway/src/modelHooks.js';
import {
  type GatewayLanguageModel,
  providers,
} from '../../../packages/gateway/src/providers/registry.js';

const sentUpstream = new Error('sent upstream');
const cacheControl = { unknown: { cache_control: { type: 'ephemeral' } } };

let bodies: Record<string, unknown>[] = [];

beforeEach(() => {
  bodies = [];

  vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

    return Promise.reject(sentUpstream);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function languageModel(provider: 'anthropic' | 'bedrock', name: string): GatewayLanguageModel {
  const definition = providers[provider] as unknown as {
    build: (config: Record<string, unknown>) => { languageModel: (id: string) => unknown };
  };

  return definition
    .build({ apiKey: 'test', region: 'us-east-1' })
    .languageModel(name) as GatewayLanguageModel;
}

describe("language model hooks leave the caller's prompt alone", () => {
  it.each([
    ['anthropic', 'claude-haiku-4-5'],
    ['bedrock', 'anthropic.claude-haiku-4-5-20251001-v1:0'],
  ] as const)('%s', async (provider, name) => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'system', content: 'Help.', providerOptions: structuredClone(cacheControl) },
      {
        role: 'user',
        content: [{ type: 'text', text: 'hello', providerOptions: structuredClone(cacheControl) }],
        providerOptions: structuredClone(cacheControl),
      },
    ];

    const providerOptions: SharedV4ProviderOptions = structuredClone(cacheControl);
    const before = structuredClone({ prompt, providerOptions });

    const model = withLanguageModelHooks(languageModel(provider, name), {
      model: `${provider}/${name}`,
      operation: 'chat.completions',
      provider,
    });

    await Promise.resolve(model.doGenerate({ prompt, providerOptions })).catch((error: unknown) => {
      if (error !== sentUpstream) throw error;
    });

    expect(bodies).toHaveLength(1);
    expect(JSON.stringify(bodies[0])).toMatch(/cache_control|cachePoint/);
    expect({ prompt, providerOptions }).toEqual(before);
  });
});
