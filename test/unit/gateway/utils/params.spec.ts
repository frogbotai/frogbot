import { describe, expect, it } from 'vitest';

import {
  forwardLanguageParams,
  parsePromptCachingOptions,
  providerOptionsNamespace,
} from '../../../../packages/gateway/src/utils/params.js';

describe('parsePromptCachingOptions', () => {
  it('returns undefined when no caching options present', () => {
    expect(parsePromptCachingOptions({})).toBeUndefined();
  });

  it('parses prompt_cache_retention', () => {
    const result = parsePromptCachingOptions({ prompt_cache_retention: 'in_memory' });

    expect(result).toEqual({ prompt_cache_retention: 'in_memory' });
  });

  it('prefers explicit cached_content over prompt_cache_key', () => {
    expect(
      parsePromptCachingOptions({
        prompt_cache_key: 'cachedContents/from-key',
        cached_content: 'cachedContents/explicit',
      }),
    ).toEqual({
      prompt_cache_key: 'cachedContents/from-key',
      cached_content: 'cachedContents/explicit',
    });
  });

  it('rejects non-string cached_content', () => {
    expect(() => parsePromptCachingOptions({ cached_content: 123 })).toThrow(
      expect.objectContaining({
        param: 'cached_content',
      }),
    );
  });

  it('parses all fields together', () => {
    const result = parsePromptCachingOptions({
      prompt_cache_key: 'key-1',
      prompt_cache_retention: '24h',
      cache_control: { type: 'ephemeral', ttl: '5m' },
    });

    expect(result).toEqual({
      prompt_cache_key: 'key-1',
      prompt_cache_retention: '24h',
      cache_control: { type: 'ephemeral', ttl: '5m' },
    });
  });

  it('ignores empty strings', () => {
    expect(parsePromptCachingOptions({ prompt_cache_key: '' })).toBeUndefined();
  });

  it('ignores non-string prompt_cache_key', () => {
    expect(parsePromptCachingOptions({ prompt_cache_key: 123 })).toBeUndefined();
  });

  it('rejects invalid prompt_cache_retention', () => {
    expect(() => parsePromptCachingOptions({ prompt_cache_retention: '7d' })).toThrow(
      expect.objectContaining({
        message: expect.stringContaining("'in_memory' or '24h'"),
        param: 'prompt_cache_retention',
      }),
    );
  });
});

describe('forwardLanguageParams', () => {
  it('merges unknown namespace into provider with snake→camel conversion', () => {
    const opts: Record<string, Record<string, unknown>> = {
      unknown: { cache_control: { type: 'ephemeral' }, prompt_cache_key: 'k1' },
    };

    forwardLanguageParams(opts, 'anthropic');

    expect(opts['anthropic']).toEqual({
      cacheControl: { type: 'ephemeral' },
      promptCacheKey: 'k1',
    });
    expect(opts['unknown']).toBeUndefined();
  });

  it('does not overwrite existing provider-namespaced values', () => {
    const opts: Record<string, Record<string, unknown>> = {
      anthropic: { cacheControl: { type: 'persistent' } },
      unknown: { cache_control: { type: 'ephemeral' } },
    };

    forwardLanguageParams(opts, 'anthropic');

    expect(opts['anthropic']['cacheControl']).toEqual({ type: 'persistent' });
  });

  it('drops bedrock cache fields and forwards non-cache fields', () => {
    const opts: Record<string, Record<string, unknown>> = {
      unknown: {
        cache_control: { type: 'ephemeral' },
        prompt_cache_key: 'key-1',
        prompt_cache_retention: '24h',
        service_tier: 'reserved',
      },
    };

    forwardLanguageParams(opts, 'bedrock');

    expect(opts['bedrock']).toEqual({ serviceTier: 'reserved' });
    expect(opts['unknown']).toBeUndefined();
  });

  it('is a no-op when no unknown namespace exists', () => {
    const opts: Record<string, Record<string, unknown>> = {
      anthropic: { thinking: { type: 'enabled' } },
    };

    forwardLanguageParams(opts, 'anthropic');

    expect(opts['anthropic']).toEqual({ thinking: { type: 'enabled' } });
  });
});

describe('providerOptionsNamespace', () => {
  it('maps black-forest-labs to the SDK blackForestLabs namespace', () => {
    expect(providerOptionsNamespace('black-forest-labs')).toBe('blackForestLabs');
  });
});
