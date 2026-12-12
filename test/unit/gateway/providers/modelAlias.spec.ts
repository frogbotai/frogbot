import { describe, expect, it } from 'vitest';

import { ModelIdError } from '../../../../packages/gateway/src/errors/gatewayError.js';
import { resolveModelAlias } from '../../../../packages/gateway/src/providers/modelAlias.js';
import type { ProviderRegistry } from '../../../../packages/gateway/src/providers/registry.js';

const provider = { languageModel: () => ({}) };
const registry = { anthropic: provider, bedrock: provider } as unknown as ProviderRegistry;

describe('resolveModelAlias', () => {
  it('sends a bare claude-* ID to anthropic when anthropic is configured', () => {
    expect(resolveModelAlias({ model: 'claude-haiku-4-5', registry })).toBe(
      'anthropic/claude-haiku-4-5',
    );
  });

  it('lets an alias win over the claude-* default', () => {
    expect(
      resolveModelAlias({
        model: 'claude-haiku-4-5',
        aliases: { 'claude-haiku-4-5': 'bedrock/anthropic.claude-haiku-4-5-20251001-v1:0' },
        registry,
      }),
    ).toBe('bedrock/anthropic.claude-haiku-4-5-20251001-v1:0');
  });

  it('maps a router slug that is not a claude ID', () => {
    expect(
      resolveModelAlias({
        model: 'fast',
        aliases: { fast: 'anthropic/claude-haiku-4-5' },
        registry,
      }),
    ).toBe('anthropic/claude-haiku-4-5');
  });

  it('leaves a bare claude-* ID alone when anthropic is not configured', () => {
    expect(
      resolveModelAlias({
        model: 'claude-haiku-4-5',
        registry: { bedrock: provider } as unknown as ProviderRegistry,
      }),
    ).toBe('claude-haiku-4-5');
  });

  it('leaves prefixed IDs and unknown names alone', () => {
    expect(resolveModelAlias({ model: 'openai/gpt-6-sol', registry })).toBe('openai/gpt-6-sol');
    expect(resolveModelAlias({ model: 'gpt-6-sol', registry })).toBe('gpt-6-sol');
  });

  it('ignores inherited keys on the alias map', () => {
    expect(resolveModelAlias({ model: 'toString', aliases: {}, registry })).toBe('toString');
  });

  it('names the alias settings in the bare-ID error', () => {
    expect(new ModelIdError('gpt-6-sol').message).toContain('ai.routers');
  });
});
