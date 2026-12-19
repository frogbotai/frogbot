import { describe, expect, it } from 'vitest';

import type { BeforeUpstreamHookArgs } from '../../../../../packages/gateway/src/hooks.js';
import {
  bedrockBeforeUpstream,
  bedrockOutputLimitDefault,
} from '../../../../../packages/gateway/src/providers/bedrock/middleware.js';
import { bedrockOutputLimit } from '../../../../../packages/gateway/src/providers/bedrock/outputLimit.js';
import { getProviderDefaultHooks } from '../../../../../packages/gateway/src/providers/middleware.js';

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
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Count to 1500.' }] }],
    params: {},
    headers: new Headers(),
    providerOptions: {},
    ...overrides,
  };
}

async function runAll(args: BeforeUpstreamHookArgs) {
  for (const hook of [...bedrockBeforeUpstream, ...getProviderDefaultHooks('bedrock')]) {
    await hook(args);
  }
}

describe('bedrockOutputLimitDefault', () => {
  it("sends the model's own limit when none is set", () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5');
    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBe(128_000);
  });

  it('finds the limit with or without the bedrock/ and region prefixes', () => {
    for (const model of [
      'bedrock/us.anthropic.claude-sonnet-5-5',
      'anthropic.claude-sonnet-5-5',
      'ca.anthropic.claude-haiku-4-5-20251001-v1:0',
    ]) {
      const args = makeArgs(model);
      void bedrockOutputLimitDefault(args);

      expect(args.params?.maxOutputTokens, model).toBeGreaterThan(4_096);
    }
  });

  it('leaves a set limit alone', () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5', { params: { maxOutputTokens: 900 } });
    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBe(900);
  });

  it('leaves a model with no known limit alone', () => {
    const args = makeArgs('us.example.unknown-model-v1');
    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBeUndefined();
  });

  it('leaves a call with no language params alone', () => {
    const args = makeArgs('amazon.titan-embed-text-v2:0', {
      operation: 'embeddings',
      messages: undefined,
      params: undefined,
    });

    void bedrockOutputLimitDefault(args);

    expect(args.params).toBeUndefined();
  });

  it('shrinks the limit to the room a large prompt leaves', () => {
    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      messages: [{ role: 'user', content: 'x'.repeat(4 * 150_000) }],
    });

    void bedrockOutputLimitDefault(args);

    const limit = args.params?.maxOutputTokens ?? 0;

    expect(limit).toBeLessThan(64_000);
    expect(limit).toBeGreaterThanOrEqual(1_024);
    expect(limit + 150_000).toBeLessThanOrEqual(200_000);
  });

  it('never goes below 1,024 when the prompt fills the window', () => {
    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      messages: [{ role: 'user', content: 'x'.repeat(4 * 199_000) }],
    });

    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBe(1_024);
  });

  it('counts tools in the prompt and skips inline file data', () => {
    const file = { type: 'file', data: 'A'.repeat(4 * 300_000), mediaType: 'image/png' };
    const withFile = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      messages: [{ role: 'user', content: [file] }],
    });

    void bedrockOutputLimitDefault(withFile);

    expect(withFile.params?.maxOutputTokens).toBe(64_000);

    const withTools = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      tools: { big: { description: 'x'.repeat(4 * 150_000) } },
    });

    void bedrockOutputLimitDefault(withTools);

    expect(withTools.params?.maxOutputTokens).toBeLessThan(64_000);
  });

  it('gives a document a cost by its size, so a large PDF shrinks the limit', () => {
    const pdf = {
      type: 'file',
      data: { type: 'data', data: 'A'.repeat(4_000_000) },
      mediaType: 'application/pdf',
    };

    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      messages: [{ role: 'user', content: [pdf] }],
    });

    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBeLessThan(200_000 - 93_750);
  });

  it('counts an inline text document against the window', () => {
    const text = 'word '.repeat((150_000 * 4) / 5);
    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Summarize.' },
            { type: 'file', mediaType: 'text/plain', data: { type: 'text', text } },
          ],
        },
      ],
    });

    void bedrockOutputLimitDefault(args);

    expect(150_000 + (args.params?.maxOutputTokens ?? 0)).toBeLessThanOrEqual(200_000);
  });

  it('prices a document typed with the bare media type text as text', () => {
    const words = Array.from({ length: 120_000 }, (_, i) => `w${(i * 7919) % 100_003}`).join(' ');
    const data = Buffer.from(words.slice(0, 600_000)).toString('base64');
    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      messages: [{ role: 'user', content: [{ type: 'file', mediaType: 'text', data }] }],
    });

    void bedrockOutputLimitDefault(args);

    expect(150_000 + (args.params?.maxOutputTokens ?? 0)).toBeLessThanOrEqual(200_000);
  });

  it('leaves the limit unset when the AI SDK reasoning option adds a budget after the hook', () => {
    const manual = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      params: { reasoning: 'high' },
    });

    const adaptive = makeArgs('us.anthropic.claude-sonnet-5-5', { params: { reasoning: 'high' } });

    void bedrockOutputLimitDefault(manual);
    void bedrockOutputLimitDefault(adaptive);

    expect(manual.params?.maxOutputTokens).toBeUndefined();
    expect(adaptive.params?.maxOutputTokens).toBe(128_000);
  });

  it('leaves room for a thinking budget so the request stays within the limit', async () => {
    const args = makeArgs('us.anthropic.claude-haiku-4-5-20251001-v1:0', {
      providerOptions: { unknown: { reasoning_effort: 'high' } },
    });

    await runAll(args);

    const config = args.providerOptions['bedrock']?.['reasoningConfig'] as {
      budgetTokens: number;
    };

    const sent = (args.params?.maxOutputTokens ?? 0) + config.budgetTokens;

    expect(config.budgetTokens).toBeGreaterThan(0);
    expect(sent).toBe(64_000);
    expect(sent).toBeGreaterThanOrEqual(config.budgetTokens + 4_096);
  });

  it('reads the budget under amazonBedrock too', () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5', {
      providerOptions: {
        amazonBedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 20_000 } },
      },
    });

    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBe(108_000);
  });

  it('ignores the budget of thinking that is not enabled', () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5', {
      providerOptions: {
        bedrock: { reasoningConfig: { type: 'adaptive', maxReasoningEffort: 'high' } },
      },
    });

    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBe(128_000);
  });

  it('leaves the request alone when the budget leaves the answer under 4,096', () => {
    const args = makeArgs('us.anthropic.claude-sonnet-5-5', {
      providerOptions: {
        bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 125_000 } },
      },
    });

    void bedrockOutputLimitDefault(args);

    expect(args.params?.maxOutputTokens).toBeUndefined();
  });
});

describe('bedrockOutputLimit', () => {
  const context = { input: 200_000, output: 64_000 };

  it('is the model limit for a small prompt', () => {
    expect(bedrockOutputLimit({ context, promptTokens: 100 })).toBe(64_000);
  });

  it('allows 15% for estimate error', () => {
    expect(bedrockOutputLimit({ context, promptTokens: 150_000 })).toBe(200_000 - 172_500);
  });

  it('subtracts a thinking budget from the fitted limit', () => {
    expect(bedrockOutputLimit({ context, promptTokens: 100, thinkingBudget: 10_000 })).toBe(54_000);
    expect(
      bedrockOutputLimit({ context, promptTokens: 100, thinkingBudget: 60_000 }),
    ).toBeUndefined();
  });
});
