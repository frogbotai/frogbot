import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL_CATALOG } from '../../../../packages/gateway/src/providers/catalog.data.js';
import {
  calculateCostUSD,
  defineModelCatalog,
  type ModelCatalogEntry,
  supportsOperation,
} from '../../../../packages/gateway/src/providers/catalog.js';

describe('calculateCostUSD', () => {
  it('prices token partitions per million tokens', () => {
    expect(
      calculateCostUSD(
        {
          inputTokens: 1_200,
          outputTokens: 500,
          cachedInputTokens: 100,
          cacheWriteTokens: 100,
          reasoningTokens: 50,
        },
        { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
      ),
    ).toBeCloseTo(0.010605);
  });

  it('returns zero without pricing', () => {
    expect(calculateCostUSD({ inputTokens: 100, outputTokens: 50 })).toBe(0);
  });
});

describe('defineModelCatalog', () => {
  const entry1: ModelCatalogEntry = {
    id: 'openai/gpt-6-sol',
    name: 'GPT-4o',
    modalities: { input: ['text'], output: ['text'] },
    operations: ['chat.completions'],
    capabilities: {},
    context: { input: 128000, output: 16384 },
    providers: ['openai'],
  };

  const entry2: ModelCatalogEntry = {
    id: 'anthropic/claude-4-sonnet',
    name: 'Claude 4 Sonnet',
    modalities: { input: ['text'], output: ['text'] },
    operations: ['chat.completions'],
    capabilities: {},
    context: { input: 200000, output: 8192 },
    providers: ['anthropic'],
  };

  it('builds a Map from entries', () => {
    const catalog = defineModelCatalog(entry1, entry2);

    expect(catalog.size).toBe(2);
    expect(catalog.get('openai/gpt-6-sol')).toBe(entry1);
    expect(catalog.get('anthropic/claude-4-sonnet')).toBe(entry2);
  });

  it('returns empty Map when no entries', () => {
    const catalog = defineModelCatalog();

    expect(catalog.size).toBe(0);
  });

  it('throws on duplicate IDs', () => {
    expect(() => defineModelCatalog(entry1, entry1)).toThrow(/Duplicate model catalog entry/);
  });
});

describe('default catalog Bedrock inference profiles', () => {
  const profiles = [
    'bedrock/global.amazon.nova-2-lite-v1:0',
    'bedrock/us.meta.llama3-1-8b-instruct-v1:0',
    'bedrock/us.meta.llama3-3-70b-instruct-v1:0',
  ];

  const bareIds = [
    'bedrock/amazon.nova-2-lite-v1:0',
    'bedrock/meta.llama3-1-8b-instruct-v1:0',
    'bedrock/meta.llama3-3-70b-instruct-v1:0',
  ];

  it('includes invocable profile IDs and excludes broken bare IDs', () => {
    for (const id of profiles) expect(DEFAULT_MODEL_CATALOG.has(id)).toBe(true);

    for (const id of bareIds) expect(DEFAULT_MODEL_CATALOG.has(id)).toBe(false);
  });
});

describe('supportsOperation', () => {
  const entry: ModelCatalogEntry = {
    id: 'openai/gpt-6-sol',
    name: 'GPT-4o',
    modalities: { input: ['text'], output: ['text'] },
    operations: ['chat.completions', 'embeddings'],
    capabilities: {},
    context: { input: 128000, output: 16384 },
    providers: ['openai'],
  };

  it('returns true for supported operations', () => {
    expect(supportsOperation(entry, 'chat.completions')).toBe(true);
    expect(supportsOperation(entry, 'responses')).toBe(true);
    expect(supportsOperation(entry, 'embeddings')).toBe(true);
  });

  it('returns false for unsupported operations', () => {
    expect(supportsOperation(entry, 'images.generations')).toBe(false);
    expect(supportsOperation(entry, 'audio.speech')).toBe(false);
  });
});
