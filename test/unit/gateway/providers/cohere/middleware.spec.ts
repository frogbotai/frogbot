import { describe, expect, it } from 'vitest';

import type { BeforeUpstreamHookArgs } from '../../../../../packages/gateway/src/hooks.js';
import { cohereThinking } from '../../../../../packages/gateway/src/providers/cohere/middleware.js';

function makeArgs(
  model: string,
  providerOptions: BeforeUpstreamHookArgs['providerOptions'],
): BeforeUpstreamHookArgs {
  return {
    phase: 'beforeUpstream',
    operation: 'chat.completions',
    requestId: 'test-req',
    startedAt: Date.now(),
    context: {},
    otel: {},
    model,
    provider: 'cohere',
    messages: [],
    params: {},
    headers: new Headers(),
    providerOptions,
  };
}

describe('cohereThinking', () => {
  it.each([
    ['high', 'enabled'],
    ['none', 'disabled'],
  ])('maps reasoning_effort %s to thinking %s and consumes it', async (effort, type) => {
    const args = makeArgs('cohere/north-mini-code-1-0', { unknown: { reasoning_effort: effort } });

    await cohereThinking(args);

    expect(args.providerOptions).toEqual({ unknown: {}, cohere: { thinking: { type } } });
  });

  it('keeps an explicit thinking', async () => {
    const thinking = { type: 'enabled', tokenBudget: 2048 };
    const args = makeArgs('north-mini-code-1-0', {
      unknown: { reasoning_effort: 'none' },
      cohere: { thinking },
    });

    await cohereThinking(args);

    expect(args.providerOptions.cohere).toEqual({ thinking });
  });

  it('leaves models without reasoning, and unknown efforts, alone', async () => {
    for (const [model, effort] of [
      ['command-r-plus', 'high'],
      ['north-mini-code-1-0', 'turbo'],
    ] as const) {
      const args = makeArgs(model, { unknown: { reasoning_effort: effort } });

      await cohereThinking(args);

      expect(args.providerOptions).toEqual({ unknown: { reasoning_effort: effort } });
    }
  });
});
