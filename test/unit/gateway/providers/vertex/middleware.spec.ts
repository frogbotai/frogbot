import { describe, expect, it } from 'vitest';

import type { BeforeUpstreamHookArgs } from '../../../../../packages/gateway/src/hooks.js';
import { geminiThinkingBudget } from '../../../../../packages/gateway/src/providers/google/middleware.js';
import { vertexBeforeUpstream } from '../../../../../packages/gateway/src/providers/vertex/middleware.js';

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
    provider: 'vertex',
    messages: [],
    params: {},
    headers: new Headers(),
    providerOptions: {},
    ...overrides,
  };
}

async function runVertexHooks(args: BeforeUpstreamHookArgs) {
  for (const hook of vertexBeforeUpstream) {
    await hook(args);
  }
}

describe('geminiThinkingBudget', () => {
  const vertexBudget = geminiThinkingBudget('vertex');

  it('maps reasoning_effort to thinkingConfig.thinkingBudget in the given namespace', async () => {
    const args = makeArgs('vertex/gemini-2.0-flash', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
      params: { maxOutputTokens: 16384 },
    });

    await vertexBudget(args);

    expect(args.providerOptions['vertex']).toEqual({
      thinkingConfig: { thinkingBudget: 13107, includeThoughts: true },
    });
    expect(args.providerOptions['google']).toBeUndefined();
  });

  it('writes google when asked, for the AI Gateway creator hook', async () => {
    const args = makeArgs('vercel/google/gemini-2.5-pro', {
      providerOptions: { unknown: { reasoning_effort: 'medium' } },
      params: { maxOutputTokens: 8192 },
    });

    await geminiThinkingBudget('google')(args);

    expect(args.providerOptions['google']).toEqual({
      thinkingConfig: { thinkingBudget: 4096, includeThoughts: true },
    });
  });

  it('turns thinking on or off for a Gemma model with only a switch, as the picker does', async () => {
    for (const [effort, thinkingConfig] of [
      ['high', { includeThoughts: true, thinkingLevel: 'high' }],
      ['none', { thinkingLevel: 'minimal' }],
    ] as const) {
      const args = makeArgs('google/gemma-4-26b-a4b-it', {
        provider: 'google',
        providerOptions: { unknown: { reasoning_effort: effort } },
      });

      await geminiThinkingBudget('google')(args);

      expect(args.providerOptions['google'], effort).toEqual({ thinkingConfig });
    }
  });

  it('leaves room for the answer when a budget would use the whole output limit', async () => {
    const args = makeArgs('vercel/google/gemini-2.5-pro', {
      providerOptions: { unknown: { reasoning_effort: 'max' } },
      params: { maxOutputTokens: 8192 },
    });

    await geminiThinkingBudget('google')(args);

    expect(args.providerOptions['google']).toEqual({
      thinkingConfig: { thinkingBudget: 7168, includeThoughts: true },
    });
  });

  it('sizes a catalog Gemini 2.5 budget from the effort and max_tokens', async () => {
    const budgetFor = async (effort: string, maxOutputTokens: number) => {
      const args = makeArgs('google/gemini-2.5-flash-lite', {
        provider: 'google',
        providerOptions: { unknown: { reasoning_effort: effort } },
        params: { maxOutputTokens },
      });

      await geminiThinkingBudget('google')(args);

      return args.providerOptions['google']?.['thinkingConfig'];
    };

    expect(await budgetFor('low', 4096)).toEqual({ thinkingBudget: 1024, includeThoughts: true });
    expect(await budgetFor('high', 4096)).toEqual({ thinkingBudget: 3072, includeThoughts: true });
    expect(await budgetFor('max', 100_000)).toEqual({
      thinkingBudget: 24576,
      includeThoughts: true,
    });
    expect(await budgetFor('none', 4096)).toEqual({ thinkingBudget: 0, includeThoughts: false });
  });

  it('sends no budget when max_tokens leaves no room for one Gemini accepts', async () => {
    const args = makeArgs('google/gemini-2.5-pro', {
      provider: 'google',
      providerOptions: { unknown: { reasoning_effort: 'low' } },
      params: { maxOutputTokens: 1100 },
    });

    await geminiThinkingBudget('google')(args);

    expect(args.providerOptions['google']).toBeUndefined();
  });

  it('sends the lowest level for none on Gemini 3, which cannot turn thinking off', async () => {
    for (const [model, thinkingLevel] of [
      ['google/gemini-3-flash-preview', 'minimal'],
      ['google/gemini-3.1-pro-preview', 'low'],
    ] as const) {
      const args = makeArgs(model, {
        provider: 'google',
        providerOptions: { unknown: { reasoning_effort: 'none' } },
      });

      await geminiThinkingBudget('google')(args);

      expect(args.providerOptions['google']?.['thinkingConfig'], model).toMatchObject({
        thinkingLevel,
      });
    }
  });

  it('skips non-Gemini models', async () => {
    const args = makeArgs('vertex/claude-3.5-sonnet', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    await vertexBudget(args);

    expect(args.providerOptions['vertex']).toBeUndefined();
  });

  it('keeps an explicit thinkingConfig in its namespace', async () => {
    const args = makeArgs('vertex/gemini-2.0-flash', {
      providerOptions: {
        unknown: { reasoning_effort: 'high' },
        vertex: { thinkingConfig: { thinkingBudget: 999 } },
      },
    });

    await vertexBudget(args);

    expect(args.providerOptions['vertex']).toEqual({ thinkingConfig: { thinkingBudget: 999 } });
  });

  it('skips if no reasoning_effort', async () => {
    const args = makeArgs('vertex/gemini-2.0-flash', {
      providerOptions: {},
    });

    await vertexBudget(args);

    expect(args.providerOptions['vertex']).toBeUndefined();
  });

  it('applies minimum budget floor', async () => {
    const args = makeArgs('vertex/gemini-2.0-flash', {
      providerOptions: { unknown: { reasoning_effort: 'low' } },
      params: { maxOutputTokens: 2048 },
    });

    await vertexBudget(args);

    expect(args.providerOptions['vertex']).toEqual({
      thinkingConfig: { thinkingBudget: 1024, includeThoughts: true },
    });
  });
});

describe('vertexBeforeUpstream', () => {
  it('sends Gemini 3 its thinking level under vertex and leaves passthrough options for the route', async () => {
    const args = makeArgs('vertex/gemini-3.5-flash', {
      providerOptions: { unknown: { reasoning_effort: 'high', safety_settings: [] } },
      params: { maxOutputTokens: 10_000 },
    });

    await runVertexHooks(args);

    expect(args.providerOptions['vertex']).toEqual({
      thinkingConfig: { thinkingLevel: 'high', includeThoughts: true },
    });
    expect(args.providerOptions['unknown']).toEqual({
      reasoning_effort: 'high',
      safety_settings: [],
    });
  });

  it('maps a Claude request to Anthropic thinking and re-homes its options under anthropic', async () => {
    const message = {
      role: 'user',
      content: [
        {
          type: 'text',
          text: 'hi',
          providerOptions: { unknown: { cache_control: { type: 'ephemeral' } } },
        },
      ],
    };

    const args = makeArgs('vertex/claude-sonnet-4-6', {
      messages: [message] as BeforeUpstreamHookArgs['messages'],
      providerOptions: { unknown: { reasoning_effort: 'high', prompt_cache_key: 'k' } },
      params: { maxOutputTokens: 10_000 },
    });

    await runVertexHooks(args);

    expect(args.providerOptions).toEqual({
      anthropic: {
        thinking: { type: 'adaptive', display: 'summarized' },
        effort: 'high',
        reasoningEffort: 'high',
        promptCacheKey: 'k',
      },
    });
    expect(message.content[0]?.providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } },
    });
  });

  it('keeps an explicit anthropic.thinking on Claude', async () => {
    const thinking = { type: 'enabled', budgetTokens: 2048 };
    const args = makeArgs('vertex/claude-sonnet-4-6', {
      providerOptions: { unknown: { reasoning_effort: 'high' }, anthropic: { thinking } },
    });

    await runVertexHooks(args);

    expect(args.providerOptions['anthropic']?.['thinking']).toEqual(thinking);
  });

  it('treats a vertex id outside the catalog as Gemini', async () => {
    const args = makeArgs('vertex/gemini-2.0-flash', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    await runVertexHooks(args);

    expect(args.providerOptions['vertex']).toHaveProperty('thinkingConfig');
    expect(args.providerOptions['anthropic']).toBeUndefined();
  });
});
