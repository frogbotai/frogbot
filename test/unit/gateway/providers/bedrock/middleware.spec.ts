import { describe, expect, it } from 'vitest';

import type { BeforeUpstreamHookArgs } from '../../../../../packages/gateway/src/hooks.js';
import {
  bedrockCachePoint,
  bedrockReasoningEffort,
  bedrockThinkingEffort,
} from '../../../../../packages/gateway/src/providers/bedrock/middleware.js';

function makeArgs(
  model: string,
  overrides: Partial<BeforeUpstreamHookArgs> = {},
): BeforeUpstreamHookArgs {
  return {
    phase: 'beforeUpstream',
    operation: 'chat.completions',
    requestId: 'test-req',
    startedAt: Date.now(),
    context: {},
    otel: {},
    model,
    provider: 'bedrock',
    messages: [],
    params: {},
    headers: new Headers(),
    providerOptions: {},
    ...overrides,
  };
}

describe('bedrockCachePoint', () => {
  it('converts message-level cache_control and consumes the marker', () => {
    const message = {
      role: 'user',
      content: 'Hello',
      providerOptions: { unknown: { cache_control: { type: 'ephemeral' } } },
    };

    const args = makeArgs('anthropic.claude-3-5-sonnet-20241022-v2:0', {
      messages: [message],
    });

    void bedrockCachePoint(args);

    expect(message.providerOptions).toHaveProperty('bedrock', {
      cachePoint: { type: 'default' },
    });
    expect(message.providerOptions.unknown).toBeUndefined();
  });

  it('converts part-level cache_control without marking the parent message', () => {
    const part = {
      type: 'text',
      text: 'Hello',
      providerOptions: { unknown: { cache_control: { type: 'ephemeral' } } },
    };

    const message = { role: 'user', content: [part] };
    const args = makeArgs('claude-4-sonnet', { messages: [message] });
    void bedrockCachePoint(args);

    expect(part.providerOptions).toHaveProperty('bedrock', {
      cachePoint: { type: 'default' },
    });
    expect(message).not.toHaveProperty('providerOptions');
  });

  it.each(['5m', '1h'] as const)('passes through a %s TTL', (ttl) => {
    const message = {
      role: 'user',
      content: 'Hello',
      providerOptions: { unknown: { cache_control: { type: 'ephemeral', ttl } } },
    };

    void bedrockCachePoint(makeArgs('claude-4-sonnet', { messages: [message] }));

    expect(message.providerOptions).toHaveProperty('bedrock', {
      cachePoint: { type: 'default', ttl },
    });
  });

  it('omits an unsupported TTL without throwing', () => {
    const message = {
      role: 'user',
      content: 'Hello',
      providerOptions: { unknown: { cache_control: { type: 'ephemeral', ttl: '24h' } } },
    };

    void bedrockCachePoint(makeArgs('claude-4-sonnet', { messages: [message] }));

    expect(message.providerOptions).toHaveProperty('bedrock', { cachePoint: { type: 'default' } });
  });

  it('maps request-level cache_control to the last message', () => {
    const first = { role: 'system', content: 'Context' };
    const last = { role: 'user', content: 'Question' };
    const args = makeArgs('claude-4-sonnet', {
      messages: [first, last],
      providerOptions: { unknown: { cache_control: { type: 'ephemeral', ttl: '1h' } } },
    });

    void bedrockCachePoint(args);

    expect(first).not.toHaveProperty('providerOptions');
    expect(last).toHaveProperty('providerOptions.bedrock.cachePoint', {
      type: 'default',
      ttl: '1h',
    });
    expect(args.providerOptions.bedrock).toBeUndefined();
    expect(args.providerOptions.unknown).toBeUndefined();
  });

  it('skips non-Anthropic models', () => {
    const message = {
      role: 'user',
      content: 'Hello',
      providerOptions: { unknown: { cache_control: { type: 'ephemeral' } } },
    };

    const args = makeArgs('amazon.nova-pro-v1:0', {
      messages: [message],
      providerOptions: {
        unknown: { cache_control: { type: 'ephemeral' } },
      },
    });

    void bedrockCachePoint(args);

    expect(args.providerOptions['bedrock']).toBeUndefined();
    expect(message.providerOptions).toEqual({ unknown: { cache_control: { type: 'ephemeral' } } });
  });

  it('skips when no cache_control in unknown namespace', () => {
    const args = makeArgs('anthropic.claude-3-5-sonnet-20241022-v2:0', {
      providerOptions: { unknown: { some_other: 'value' } },
    });

    void bedrockCachePoint(args);

    expect(args.providerOptions['bedrock']).toBeUndefined();
  });

  it('skips when no providerOptions', () => {
    const args = makeArgs('anthropic.claude-3-5-sonnet-20241022-v2:0', { providerOptions: {} });
    void bedrockCachePoint(args);

    expect(args.providerOptions['bedrock']).toBeUndefined();
  });
});

describe('bedrockThinkingEffort', () => {
  it('re-homes the /v1/messages thinking param as reasoningConfig', () => {
    const args = makeArgs('global.anthropic.claude-haiku-4-5-20251001-v1:0', {
      operation: 'messages',
      providerOptions: { anthropic: { thinking: { type: 'enabled', budgetTokens: 2048 } } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'enabled', budgetTokens: 2048 },
    });
  });

  it('keeps the adaptive thinking display when re-homing it', () => {
    const args = makeArgs('global.anthropic.claude-sonnet-5', {
      operation: 'messages',
      providerOptions: { anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'adaptive', display: 'summarized' },
    });
  });

  it('translates reasoning_effort to reasoningConfig for Claude on Bedrock', () => {
    const args = makeArgs('anthropic.claude-sonnet-4-20250514-v1:0', {
      params: { maxOutputTokens: 10000 },
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'enabled', budgetTokens: 8000 },
    });
  });

  it('fires for alias model IDs containing "claude"', () => {
    const args = makeArgs('claude-4-sonnet', {
      params: { maxOutputTokens: 10000 },
      providerOptions: { unknown: { reasoning_effort: 'low' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'enabled', budgetTokens: 1500 },
    });
  });

  it('applies the minimum budget floor', () => {
    const args = makeArgs('claude-4-sonnet', {
      params: { maxOutputTokens: 1000 },
      providerOptions: { unknown: { reasoning_effort: 'minimal' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'enabled', budgetTokens: 1024 },
    });
  });

  it('skips effort "none"', () => {
    const args = makeArgs('claude-4-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'none' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toBeUndefined();
  });

  it('skips non-Claude models', () => {
    const args = makeArgs('amazon.nova-pro-v1:0', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toBeUndefined();
  });

  it('does not override explicit reasoningConfig', () => {
    const args = makeArgs('claude-4-sonnet', {
      params: { maxOutputTokens: 10000 },
      providerOptions: {
        unknown: { reasoning_effort: 'high' },
        bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 2048 } },
      },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'enabled', budgetTokens: 2048 },
    });
  });

  it('skips when no reasoning_effort present', () => {
    const args = makeArgs('claude-4-sonnet', {
      providerOptions: { unknown: { some_other: 'value' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toBeUndefined();
  });

  it('keeps manual reasoningConfig for Claude 4.5', () => {
    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      params: { maxOutputTokens: 10000 },
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'enabled', budgetTokens: 8000 },
    });
  });

  it('sends adaptive reasoningConfig with maxReasoningEffort for Claude 5.5', () => {
    const args = makeArgs('us.anthropic.claude-haiku-5-5', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort: 'high' },
    });
  });

  it('passes xhigh through on adaptive models', () => {
    const args = makeArgs('global.anthropic.claude-opus-5-5', {
      providerOptions: { unknown: { reasoning_effort: 'xhigh' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort: 'xhigh' },
    });
  });

  it('maps minimal to low on adaptive models', () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5', {
      providerOptions: { unknown: { reasoning_effort: 'minimal' } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort: 'low' },
    });
  });

  it('sets nothing for none or an unknown effort on adaptive models', () => {
    for (const effort of ['none', 'turbo']) {
      const args = makeArgs('us.anthropic.claude-sonnet-5-5', {
        providerOptions: { unknown: { reasoning_effort: effort } },
      });

      void bedrockThinkingEffort(args);

      expect(args.providerOptions['bedrock']).toBeUndefined();
    }
  });

  it('keeps explicit reasoningConfig on adaptive models', () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5', {
      providerOptions: {
        unknown: { reasoning_effort: 'high' },
        bedrock: { reasoningConfig: { type: 'disabled' } },
      },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({ reasoningConfig: { type: 'disabled' } });
  });

  it('adds maxReasoningEffort to explicit adaptive thinking on adaptive models', () => {
    const args = makeArgs('us.anthropic.claude-haiku-5-5', {
      operation: 'messages',
      providerOptions: {
        unknown: { reasoning_effort: 'xhigh' },
        anthropic: { thinking: { type: 'adaptive', display: 'omitted' } },
      },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'adaptive', display: 'omitted', maxReasoningEffort: 'xhigh' },
    });
  });

  it('adds maxReasoningEffort to explicitly disabled thinking on adaptive models', () => {
    const args = makeArgs('us.anthropic.claude-haiku-5-5', {
      operation: 'messages',
      providerOptions: {
        unknown: { reasoning_effort: 'low' },
        anthropic: { thinking: { type: 'disabled' } },
      },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({
      reasoningConfig: { type: 'disabled', maxReasoningEffort: 'low' },
    });
  });

  it('re-homes explicit thinking without an effort unchanged on adaptive models', () => {
    const args = makeArgs('us.anthropic.claude-haiku-5-5', {
      operation: 'messages',
      providerOptions: { anthropic: { thinking: { type: 'adaptive' } } },
    });

    void bedrockThinkingEffort(args);

    expect(args.providerOptions['bedrock']).toEqual({ reasoningConfig: { type: 'adaptive' } });
  });

  it('ignores the effort with explicit thinking on manual models', () => {
    for (const thinking of [{ type: 'enabled', budgetTokens: 2048 }, { type: 'disabled' }]) {
      const args = makeArgs('global.anthropic.claude-haiku-4-5-20251001-v1:0', {
        operation: 'messages',
        providerOptions: { unknown: { reasoning_effort: 'high' }, anthropic: { thinking } },
      });

      void bedrockThinkingEffort(args);

      expect(args.providerOptions['bedrock']).toEqual({ reasoningConfig: thinking });
    }
  });
});

describe('bedrockReasoningEffort', () => {
  const effortArgs = (model: string, bedrock?: Record<string, unknown>) =>
    makeArgs(model, {
      providerOptions: {
        unknown: { reasoning_effort: 'minimal' },
        ...(bedrock ? { bedrock } : {}),
      },
    });

  it('sends a catalog effort model maxReasoningEffort and consumes reasoning_effort', async () => {
    const args = effortArgs('bedrock/global.openai.gpt-6.2-astra');

    await bedrockReasoningEffort(args);

    expect(args.providerOptions).toEqual({
      unknown: {},
      bedrock: { reasoningConfig: { type: 'enabled', maxReasoningEffort: 'low' } },
    });
  });

  it('keeps an explicit reasoningConfig', async () => {
    const reasoningConfig = { type: 'disabled' };
    const args = effortArgs('global.openai.gpt-6.2-astra', { reasoningConfig });

    await bedrockReasoningEffort(args);

    expect(args.providerOptions).toEqual({ unknown: {}, bedrock: { reasoningConfig } });
  });

  it('turns thinking on for a catalog toggle model, and off for none', async () => {
    for (const model of [
      'bedrock/deepseek.v3.2',
      'bedrock/moonshotai.kimi-k2.5',
      'qwen.qwen3-32b-v1:0',
      'bedrock/zai.glm-5',
    ]) {
      for (const [effort, type] of [
        ['high', 'enabled'],
        ['minimal', 'enabled'],
        ['none', 'disabled'],
      ] as const) {
        const args = makeArgs(model, {
          providerOptions: { unknown: { reasoning_effort: effort } },
        });

        await bedrockReasoningEffort(args);

        expect(args.providerOptions, `${model} ${effort}`).toEqual({
          unknown: {},
          bedrock: { additionalModelRequestFields: { reasoningConfig: { type } } },
        });
      }
    }
  });

  it('keeps the caller’s other request fields and an explicit toggle', async () => {
    const kept = effortArgs('bedrock/deepseek.v3.2', {
      additionalModelRequestFields: { top_k: 5 },
    });

    await bedrockReasoningEffort(kept);

    expect(kept.providerOptions['bedrock']).toEqual({
      additionalModelRequestFields: { top_k: 5, reasoningConfig: { type: 'enabled' } },
    });

    const explicit = effortArgs('bedrock/deepseek.v3.2', {
      additionalModelRequestFields: { reasoningConfig: { type: 'disabled' } },
    });

    await bedrockReasoningEffort(explicit);

    expect(explicit.providerOptions['bedrock']).toEqual({
      additionalModelRequestFields: { reasoningConfig: { type: 'disabled' } },
    });
  });

  it('only consumes the effort on Claude and on models the catalog lists without one', async () => {
    for (const model of ['meta.llama3-70b-instruct-v1:0', 'anthropic.claude-opus-4-7']) {
      const args = effortArgs(model);

      await bedrockReasoningEffort(args);

      expect(args.providerOptions).toEqual({ unknown: {} });
    }
  });
});
