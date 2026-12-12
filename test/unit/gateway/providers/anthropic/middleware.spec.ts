import { describe, expect, it } from 'vitest';

import type { BeforeUpstreamHookArgs } from '../../../../../packages/gateway/src/hooks.js';
import { claudeThinkingEffort } from '../../../../../packages/gateway/src/providers/anthropic/middleware.js';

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
    provider: 'anthropic',
    messages: [],
    params: {},
    headers: new Headers(),
    providerOptions: {},
    ...overrides,
  };
}

describe('claudeThinkingEffort', () => {
  it('maps reasoning_effort high → thinking.budget_tokens for Claude', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
      params: { maxOutputTokens: 16384 },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'enabled', budgetTokens: 13107 },
    });
  });

  it('maps reasoning_effort medium → ~50% of maxOutputTokens', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'medium' } },
      params: { maxOutputTokens: 10000 },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'enabled', budgetTokens: 5000 },
    });
  });

  it('applies minimum budget floor of 1024', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'low' } },
      params: { maxOutputTokens: 2048 },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'enabled', budgetTokens: 1024 },
    });
  });

  it('uses default maxOutputTokens when not specified', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
      params: {},
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'enabled', budgetTokens: 13107 },
    });
  });

  it('skips non-Claude models', async () => {
    const args = makeArgs('openai/gpt-6-sol', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toBeUndefined();
  });

  it('skips if anthropic.thinking is already explicitly set', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: {
        unknown: { reasoning_effort: 'high' },
        anthropic: { thinking: { type: 'enabled', budget_tokens: 999 } },
      },
    });

    await claudeThinkingEffort(args);

    expect((args.providerOptions['anthropic'] as any).thinking.budget_tokens).toBe(999);
  });

  it('skips if no reasoning_effort provided', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: { openai: {} },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toBeUndefined();
  });

  it('returns 0 for effort "none"', async () => {
    const args = makeArgs('anthropic/claude-4-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'none' } },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toBeUndefined();
  });

  it('keeps manual thinking for Claude 4.5', async () => {
    const args = makeArgs('anthropic/claude-haiku-4-5-20251001', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
      params: { maxOutputTokens: 10000 },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'enabled', budgetTokens: 8000 },
    });
  });

  it('keeps manual thinking for date-suffixed Claude 3.7 and 4 IDs', async () => {
    for (const model of [
      'anthropic/claude-3-7-sonnet-20250219',
      'anthropic/claude-sonnet-4-20250514',
    ]) {
      const args = makeArgs(model, {
        providerOptions: { unknown: { reasoning_effort: 'high' } },
        params: { maxOutputTokens: 10000 },
      });

      await claudeThinkingEffort(args);

      expect(args.providerOptions['anthropic']).toEqual({
        thinking: { type: 'enabled', budgetTokens: 8000 },
      });
    }
  });

  it('sends adaptive thinking with effort for Claude 5.5', async () => {
    const args = makeArgs('anthropic/claude-haiku-5-5', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'adaptive', display: 'summarized' },
      effort: 'high',
    });
  });

  it('passes xhigh and max through on adaptive models', async () => {
    for (const effort of ['xhigh', 'max']) {
      const args = makeArgs('anthropic/claude-opus-5-5', {
        providerOptions: { unknown: { reasoning_effort: effort } },
      });

      await claudeThinkingEffort(args);

      expect(args.providerOptions['anthropic']).toEqual({
        thinking: { type: 'adaptive', display: 'summarized' },
        effort,
      });
    }
  });

  it('maps minimal to low on adaptive models', async () => {
    const args = makeArgs('anthropic/claude-sonnet-5-5', {
      providerOptions: { unknown: { reasoning_effort: 'minimal' } },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'adaptive', display: 'summarized' },
      effort: 'low',
    });
  });

  it('sets nothing for none or an unknown effort on adaptive models', async () => {
    for (const effort of ['none', 'turbo']) {
      const args = makeArgs('anthropic/claude-sonnet-5-5', {
        providerOptions: { unknown: { reasoning_effort: effort } },
      });

      await claudeThinkingEffort(args);

      expect(args.providerOptions['anthropic']).toBeUndefined();
    }
  });

  it('adds the effort to explicit adaptive thinking on adaptive models', async () => {
    const args = makeArgs('anthropic/claude-sonnet-5-5', {
      operation: 'messages',
      providerOptions: {
        unknown: { reasoning_effort: 'xhigh' },
        anthropic: { thinking: { type: 'adaptive', display: 'omitted' } },
      },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'adaptive', display: 'omitted' },
      effort: 'xhigh',
    });
  });

  it('adds the effort to explicitly disabled thinking on adaptive models', async () => {
    const args = makeArgs('anthropic/claude-sonnet-5-5', {
      operation: 'messages',
      providerOptions: {
        unknown: { reasoning_effort: 'high' },
        anthropic: { thinking: { type: 'disabled' } },
      },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'disabled' },
      effort: 'high',
    });
  });

  it('keeps an explicit anthropic effort over reasoning_effort', async () => {
    const args = makeArgs('anthropic/claude-sonnet-5-5', {
      providerOptions: {
        unknown: { reasoning_effort: 'high' },
        anthropic: { thinking: { type: 'adaptive' }, effort: 'low' },
      },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({
      thinking: { type: 'adaptive' },
      effort: 'low',
    });
  });

  it('keeps explicit thinking without an effort on adaptive models', async () => {
    const args = makeArgs('anthropic/claude-sonnet-5-5', {
      providerOptions: { anthropic: { thinking: { type: 'adaptive' } } },
    });

    await claudeThinkingEffort(args);

    expect(args.providerOptions['anthropic']).toEqual({ thinking: { type: 'adaptive' } });
  });

  it('ignores the effort with explicit thinking on manual models', async () => {
    for (const thinking of [{ type: 'enabled', budgetTokens: 2048 }, { type: 'disabled' }]) {
      const args = makeArgs('anthropic/claude-sonnet-4-5', {
        operation: 'messages',
        providerOptions: { unknown: { reasoning_effort: 'high' }, anthropic: { thinking } },
      });

      await claudeThinkingEffort(args);

      expect(args.providerOptions['anthropic']).toEqual({ thinking });
    }
  });
});
