import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BeforeUpstreamHookArgs } from '../../../../../packages/gateway/src/hooks.js';
import {
  bedrockReasoningEffort,
  bedrockThinkingEffort,
} from '../../../../../packages/gateway/src/providers/bedrock/middleware.js';
import { forwardLanguageParams } from '../../../../../packages/gateway/src/utils/params.js';
import { createWireApp } from '../wireApp.js';

function args(
  model: string,
  providerOptions: Record<string, Record<string, unknown>>,
): BeforeUpstreamHookArgs {
  return {
    phase: 'beforeUpstream',
    operation: 'chat.completions',
    requestId: 'r',
    startedAt: Date.now(),
    context: {},
    otel: {},
    model,
    provider: 'bedrock',
    providerOptions,
  } as BeforeUpstreamHookArgs;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function chat(body: Record<string, unknown>) {
  const wire = createWireApp(['bedrock']);
  const response = await wire.app.request('http://localhost/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], stream: true, ...body }),
  });

  await response.text();

  return wire.requests[0]?.body;
}

describe('bedrockReasoningEffort: caller options win', () => {
  it('chat: keeps a passthrough additional_model_request_fields beside the preset', async () => {
    const upstream = await chat({
      model: 'bedrock/us.amazon.nova-2-lite-v1:0',
      reasoning_effort: 'none',
      additional_model_request_fields: { top_k: 5 },
    });

    expect(upstream['additionalModelRequestFields']).toEqual({
      top_k: 5,
      reasoningConfig: { type: 'disabled' },
    });
  });

  it('chat: an explicit passthrough reasoningConfig wins over the off preset', async () => {
    const reasoningConfig = { type: 'enabled', maxReasoningEffort: 'low' };
    const upstream = await chat({
      model: 'bedrock/us.amazon.nova-2-lite-v1:0',
      reasoning_effort: 'none',
      additional_model_request_fields: { reasoningConfig },
    });

    expect(upstream['additionalModelRequestFields']).toEqual({ reasoningConfig });
  });

  it('amazonBedrock caller options: the preset still reaches the wire', async () => {
    const a = args('bedrock/us.amazon.nova-2-lite-v1:0', {
      unknown: { reasoning_effort: 'none' },
      amazonBedrock: { additionalModelRequestFields: { top_k: 5 } },
    });

    await bedrockReasoningEffort(a);

    let body: Record<string, unknown> | undefined;

    vi.stubGlobal('fetch', (_: unknown, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;

      return Promise.reject(new Error('captured'));
    });

    const model = createAmazonBedrock({
      region: 'us-east-1',
      credentialProvider: () => Promise.resolve({ accessKeyId: 't', secretAccessKey: 't' }),
    })('us.amazon.nova-2-lite-v1:0');

    await Promise.resolve(
      model.doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        providerOptions: a.providerOptions as never,
      }),
    ).catch(() => undefined);

    expect(body?.['additionalModelRequestFields']).toEqual({
      top_k: 5,
      reasoningConfig: { type: 'disabled' },
    });
  });

  it('Mantle: the caller’s explicit openai.reasoningSummary wins', async () => {
    const a = args('bedrock/openai.gpt-5.5', {
      unknown: { reasoning_effort: 'high' },
      openai: { reasoningSummary: 'detailed' },
    });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['openai']?.['reasoningSummary']).toBe('detailed');
  });

  it('Converse GPT none: the caller’s explicit additionalModelRequestFields.reasoning wins', async () => {
    const a = args('bedrock/global.openai.gpt-5.6-luna', {
      unknown: { reasoning_effort: 'none' },
      bedrock: { additionalModelRequestFields: { reasoning: { effort: 'low' } } },
    });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['bedrock']).toEqual({
      additionalModelRequestFields: { reasoning: { effort: 'low' } },
    });
  });

  it('Mantle Gemma (none/high only): medium is applied, not dropped', async () => {
    const a = args('bedrock/google.gemma-4-26b-a4b', { unknown: { reasoning_effort: 'medium' } });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['openai']).toBeDefined();
  });

  it('Mantle GPT: minimal maps like Converse does (to low), not dropped', async () => {
    const a = args('bedrock/openai.gpt-5.5', { unknown: { reasoning_effort: 'minimal' } });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['openai']).toBeDefined();
  });

  it('toggle model: a garbage effort does not turn thinking on', async () => {
    const a = args('bedrock/deepseek.v3.2', { unknown: { reasoning_effort: 'banana' } });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['bedrock']).toBeUndefined();
  });

  it('chat: a camelCase passthrough additionalModelRequestFields survives beside the preset', async () => {
    const upstream = await chat({
      model: 'bedrock/us.amazon.nova-2-lite-v1:0',
      reasoning_effort: 'none',
      additionalModelRequestFields: { top_k: 5 },
    });

    expect(upstream['additionalModelRequestFields']).toEqual({
      top_k: 5,
      reasoningConfig: { type: 'disabled' },
    });
  });

  it('chat: an explicit passthrough reasoningConfig wins on a Converse effort model (Nova)', async () => {
    const upstream = await chat({
      model: 'bedrock/us.amazon.nova-2-lite-v1:0',
      reasoning_effort: 'high',
      additional_model_request_fields: { reasoningConfig: { type: 'disabled' } },
    });

    expect(upstream['additionalModelRequestFields']).toEqual({
      reasoningConfig: { type: 'disabled' },
    });
  });

  it('chat: an explicit passthrough reasoning.effort wins on Converse GPT', async () => {
    const upstream = await chat({
      model: 'bedrock/global.openai.gpt-5.6-luna',
      reasoning_effort: 'high',
      additional_model_request_fields: { reasoning: { effort: 'low' } },
    });

    expect(upstream['additionalModelRequestFields']).toEqual({ reasoning: { effort: 'low' } });
  });

  it('Converse GPT none: a caller reasoning field without effort keeps effort none', async () => {
    const a = args('bedrock/global.openai.gpt-5.6-luna', {
      unknown: { reasoning_effort: 'none' },
      bedrock: { additionalModelRequestFields: { reasoning: { summary: 'detailed' } } },
    });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['bedrock']).toEqual({
      additionalModelRequestFields: { reasoning: { summary: 'detailed', effort: 'none' } },
    });
  });

  it('amazonBedrock caller: Converse effort path writes there too (Nova)', async () => {
    const a = args('bedrock/us.amazon.nova-2-lite-v1:0', {
      unknown: { reasoning_effort: 'high' },
      amazonBedrock: { additionalModelRequestFields: { top_k: 5 } },
    });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['amazonBedrock']?.['reasoningConfig']).toEqual({
      type: 'enabled',
      maxReasoningEffort: 'high',
    });
    expect(a.providerOptions['bedrock']).toBeUndefined();
  });

  it('Mantle: max maps to the highest level, minimal to low, medium on Gemma to high', async () => {
    const pick = async (model: string, effort: string) => {
      const a = args(model, { unknown: { reasoning_effort: effort } });
      await bedrockReasoningEffort(a);

      return (a.providerOptions['openai'] as { reasoningEffort?: string } | undefined)
        ?.reasoningEffort;
    };

    expect(await pick('bedrock/openai.gpt-5.5', 'max')).toBe('xhigh');
    expect(await pick('bedrock/openai.gpt-5.5', 'minimal')).toBe('low');
    expect(await pick('bedrock/google.gemma-4-26b-a4b', 'medium')).toBe('high');
    expect(await pick('bedrock/openai.gpt-5.5', 'banana')).toBeUndefined();
  });

  it('Converse effort model: an effort the catalog lacks is clamped like Mantle (Nova max)', async () => {
    const a = args('bedrock/us.amazon.nova-2-lite-v1:0', { unknown: { reasoning_effort: 'max' } });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['bedrock']?.['reasoningConfig']).toEqual({
      type: 'enabled',
      maxReasoningEffort: 'high',
    });
  });

  it('chat: a top-level passthrough reasoning_config keeps thinking off', async () => {
    for (const model of ['bedrock/deepseek.v3.2', 'bedrock/us.amazon.nova-2-lite-v1:0']) {
      const upstream = await chat({
        model,
        reasoning_effort: 'high',
        reasoning_config: { type: 'disabled' },
      });

      expect(JSON.stringify(upstream), model).not.toContain('"enabled"');
    }
  });

  it('amazonBedrock caller: a passthrough moves into amazonBedrock on Nova', async () => {
    const a = args('bedrock/us.amazon.nova-2-lite-v1:0', {
      unknown: { reasoning_effort: 'high', additional_model_request_fields: { top_k: 5 } },
      amazonBedrock: { serviceTier: 'priority' },
    });

    await bedrockReasoningEffort(a);

    expect(a.providerOptions['unknown']).toEqual({});
    expect(a.providerOptions['amazonBedrock']).toEqual({
      serviceTier: 'priority',
      reasoningConfig: { type: 'enabled', maxReasoningEffort: 'high' },
      additionalModelRequestFields: { top_k: 5 },
    });
  });

  it('chat: a flat reasoning_effort in gpt-oss request fields wins', async () => {
    const upstream = await chat({
      model: 'bedrock/openai.gpt-oss-120b-1:0',
      reasoning_effort: 'high',
      additional_model_request_fields: { reasoning_effort: 'low' },
    });

    expect(upstream['additionalModelRequestFields']).toEqual({ reasoning_effort: 'low' });
  });

  it('chat: a passthrough reasoning_config reaches amazonBedrock when the caller uses it', () => {
    const providerOptions: Record<string, Record<string, unknown>> = {
      unknown: { reasoning_config: { type: 'disabled' } },
      amazonBedrock: { serviceTier: 'priority' },
    };

    forwardLanguageParams(providerOptions, 'bedrock');

    expect(providerOptions).toEqual({
      amazonBedrock: { serviceTier: 'priority', reasoningConfig: { type: 'disabled' } },
    });
  });

  it('Claude: the effort goes to amazonBedrock when the caller uses it', async () => {
    const a = args('bedrock/us.anthropic.claude-opus-4-7', {
      unknown: { reasoning_effort: 'high' },
      amazonBedrock: { serviceTier: 'priority' },
    });

    await bedrockThinkingEffort(a);

    expect(a.providerOptions['bedrock']).toBeUndefined();
    expect(a.providerOptions['amazonBedrock']).toMatchObject({
      serviceTier: 'priority',
      reasoningConfig: { maxReasoningEffort: 'high' },
    });
  });

  it('regional and in-region Nova IDs the catalog lacks still get the effort', async () => {
    for (const model of [
      'bedrock/amazon.nova-2-lite-v1:0',
      'bedrock/apac.amazon.nova-2-lite-v1:0',
    ]) {
      const a = args(model, { unknown: { reasoning_effort: 'high' } });

      await bedrockReasoningEffort(a);

      expect(a.providerOptions['bedrock'], model).toEqual({
        reasoningConfig: { type: 'enabled', maxReasoningEffort: 'high' },
      });
    }
  });

  it('chat: Nova high drops temperature, topP, topK and maxTokens, which Nova rejects with it', async () => {
    const sampling = { temperature: 0.7, top_p: 0.9, max_tokens: 2000 };
    const high = await chat({
      model: 'bedrock/us.amazon.nova-2-lite-v1:0',
      reasoning_effort: 'high',
      ...sampling,
    });

    const low = await chat({
      model: 'bedrock/us.amazon.nova-2-lite-v1:0',
      reasoning_effort: 'low',
      ...sampling,
    });

    expect(high).not.toHaveProperty('inferenceConfig.temperature');
    expect(high).not.toHaveProperty('inferenceConfig.topP');
    expect(high).not.toHaveProperty('inferenceConfig.maxTokens');
    expect(low['inferenceConfig']).toMatchObject({ temperature: 0.7, topP: 0.9, maxTokens: 2000 });
  });
});
