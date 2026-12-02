import type { LanguageModelV4 } from '@ai-sdk/provider';
import { MockLanguageModelV4, MockProviderV4 } from 'ai/test';
import type { Mock } from 'vitest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../../../../../packages/gateway/src/app.js';
import type { ProviderRegistry } from '../../../../../packages/gateway/src/providers/registry.js';
import { forwardResponseParams } from '../../../../../packages/gateway/src/routes/responses/handler.js';
import { parseResponsesRequest } from '../../../../../packages/gateway/src/routes/responses/schema.js';
import {
  firstCallOptions,
  generateResult,
  mockDoGenerate,
  mockDoStream,
  v4Usage,
} from '../mockModels.js';

function setTemperature(params: { temperature?: number } | undefined, temperature: number) {
  if (!params) throw new Error('beforeUpstream received no params');
  params.temperature = temperature;
}

describe('responsesRoute', () => {
  it('serves non-streaming POST /v1/responses', async () => {
    const doGenerate = mockDoGenerate(
      generateResult({
        content: [{ type: 'text', text: 'hello frog' }],
        usage: v4Usage(3, 2),
        response: {
          id: 'resp_test',
          modelId: 'gpt-6-luna',
          timestamp: new Date('2026-07-03T00:00:00.000Z'),
        },
      }),
    );

    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'hi' }] }],
        previous_response_id: 'resp_prev',
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: 'resp_test',
      object: 'response',
      previous_response_id: 'resp_prev',
      output_text: 'hello frog',
      usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
    });
    expect(doGenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.arrayContaining([expect.objectContaining({ role: 'user' })]),
      }),
    );
  });

  it('routes responses operation through hooks', async () => {
    const beforeUpstream = vi.fn();
    const doGenerate = mockDoGenerate(generateResult({ content: [{ type: 'text', text: 'hi' }] }));
    const app = createApp({
      registry: {
        anthropic: new MockProviderV4({
          languageModels: {
            'claude-sonnet-4': new MockLanguageModelV4({ doGenerate }),
          },
        }),
      } as unknown as ProviderRegistry,
      hooks: {
        beforeUpstream: [
          (args) => {
            beforeUpstream(args);
            setTemperature(args.params, 0.25);
          },
        ],
      },
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'anthropic/claude-sonnet-4', input: 'hi' }),
    });

    expect(res.status).toBe(200);
    expect(beforeUpstream).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'responses',
        provider: 'anthropic',
        providerOptions: {},
      }),
    );
    expect(doGenerate).toHaveBeenCalledWith(expect.objectContaining({ temperature: 0.25 }));
  });

  it('passes tools, tool_choice, structured output, and instructions to the model', async () => {
    const doGenerate = mockDoGenerate(
      generateResult({
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call_1',
            toolName: 'get_weather',
            input: JSON.stringify({ city: 'Paris' }),
          },
        ],
        finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
        usage: v4Usage(3, 2),
        response: {
          id: 'resp_tools',
          modelId: 'gpt-6-luna',
          timestamp: new Date('2026-07-03T00:00:00.000Z'),
        },
      }),
    );

    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: 'what is the weather',
        instructions: 'You are a weather bot',
        tools: [
          {
            type: 'function',
            name: 'get_weather',
            parameters: { type: 'object', properties: { city: { type: 'string' } } },
          },
        ],
        tool_choice: 'auto',
        text: {
          format: {
            type: 'json_schema',
            name: 'weather',
            schema: { type: 'object', properties: { temp: { type: 'number' } } },
          },
        },
      }),
    });

    expect(res.status).toBe(200);

    const body = await res.json();

    expect(body.output).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'function_call', name: 'get_weather', call_id: 'call_1' }),
      ]),
    );

    const call = firstCallOptions(doGenerate) as Record<string, any>;

    expect(call.tools).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'function', name: 'get_weather' })]),
    );
    expect(call.toolChoice).toMatchObject({ type: 'auto' });
    expect(call.responseFormat).toMatchObject({ type: 'json' });

    const instructionMsg = call.prompt.find((m: any) => m.role === 'system');
    const instructionText =
      typeof instructionMsg?.content === 'string'
        ? instructionMsg.content
        : instructionMsg?.content?.map((p: any) => p.text).join('');

    expect(instructionText).toContain('You are a weather bot');
  });

  it('reflects parallel_tool_calls and envelope fields in the non-streaming response', async () => {
    const doGenerate = mockDoGenerate(
      generateResult({
        content: [{ type: 'text', text: 'done' }],
        usage: v4Usage(3, 2),
        providerMetadata: { openai: { service_tier: 'flex' } },
        response: {
          id: 'resp_env',
          modelId: 'gpt-6-luna',
          timestamp: new Date('2026-07-03T00:00:00.000Z'),
        },
      }),
    );

    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: 'hi',
        parallel_tool_calls: false,
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: 'completed',
      incomplete_details: null,
      completed_at: 1783036800,
      error: null,
      parallel_tool_calls: false,
      service_tier: 'flex',
    });
  });

  it('returns an OpenAI-shaped error envelope when generateText throws', async () => {
    const doGenerate = vi.fn<LanguageModelV4['doGenerate']>(() =>
      Promise.reject(new Error('upstream exploded')),
    );

    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-6-luna', input: 'hi' }),
    });

    expect(res.status).toBe(500);

    const body = await res.json();

    expect(body).toHaveProperty('error');
    expect(body.error).toMatchObject({ type: 'server_error', message: expect.any(String) });
  });

  it('serves streaming POST /v1/responses', async () => {
    const doStream = mockDoStream([
      { type: 'text-start', id: 'txt_1' },
      { type: 'text-delta', id: 'txt_1', delta: 'hello' },
      { type: 'text-delta', id: 'txt_1', delta: ' stream' },
      { type: 'text-end', id: 'txt_1' },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: v4Usage(3, 2) },
    ]);

    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doStream }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-6-luna', input: 'hi', stream: true }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const text = await res.text();

    expect(text).toContain('event: response.created');
    expect(text).toContain('event: response.output_text.delta');
    expect(text).toContain('"delta":"hello"');
    expect(text).toContain('event: response.completed');
    expect(text).not.toContain('[DONE]');
    expect(doStream).toHaveBeenCalledWith(expect.objectContaining({ includeRawChunks: true }));
  });

  it('passes the assembled streaming response to afterUpstream hooks', async () => {
    const afterUpstream = vi.fn();
    const doStream = mockDoStream([
      { type: 'text-start', id: 'txt_1' },
      { type: 'text-delta', id: 'txt_1', delta: 'hello' },
      { type: 'text-end', id: 'txt_1' },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: v4Usage(3, 1) },
    ]);

    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doStream }) },
        }),
      } as unknown as ProviderRegistry,
      hooks: { afterUpstream: [afterUpstream] },
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-6-luna', input: 'hi', stream: true }),
    });

    expect(res.status).toBe(200);

    await res.text();

    expect(afterUpstream).toHaveBeenCalledWith(
      expect.objectContaining({
        response: expect.objectContaining({ messages: expect.any(Array) }),
      }),
    );
  });
});

describe('responsesRoute passthrough', () => {
  async function callResponses(model: string, modelName: string, body: Record<string, unknown>) {
    const doGenerate = mockDoGenerate(
      generateResult({ content: [{ type: 'text', text: 'hello' }] }),
    );

    const app = createApp({
      registry: {
        [model.split('/')[0]]: new MockProviderV4({
          languageModels: { [modelName]: new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, input: 'hi', ...body }),
    });

    expect(res.status).toBe(200);

    return firstCallOptions(doGenerate).providerOptions;
  }

  it('moves a top-level gateway field to providerOptions.gateway on Vercel', async () => {
    const providerOptions = await callResponses('vercel/acme/model', 'acme/model', {
      gateway: { order: ['bedrock', 'anthropic'] },
    });

    expect(providerOptions?.gateway).toEqual({ order: ['bedrock', 'anthropic'] });
  });

  it('forwards OpenRouter provider, models and plugins', async () => {
    const providerOptions = await callResponses('openrouter/acme/model', 'acme/model', {
      provider: { order: ['anthropic'], allow_fallbacks: false },
      models: ['acme/model', 'acme/backup'],
      plugins: [{ id: 'web' }],
    });

    expect(providerOptions?.openrouter).toEqual({
      provider: { order: ['anthropic'], allow_fallbacks: false },
      models: ['acme/model', 'acme/backup'],
      plugins: [{ id: 'web' }],
    });
  });

  it('forwards reasoning effort to other providers through their middleware', async () => {
    const providerOptions = await callResponses('google/gemini', 'gemini', {
      reasoning: { effort: 'high' },
      some_other_field: 'preserved',
    });

    expect(providerOptions?.google).toMatchObject({
      someOtherField: 'preserved',
      thinkingConfig: { thinkingBudget: expect.any(Number) },
    });
  });
});

describe('forwardResponseParams', () => {
  const parse = (body: Record<string, unknown>) =>
    parseResponsesRequest({ model: 'x', input: 'hi', ...body });

  it('maps Group A cross-provider params to top-level AI SDK options', () => {
    const { params } = forwardResponseParams(
      parse({
        temperature: 0.7,
        top_p: 0.9,
        top_k: 40,
        max_output_tokens: 256,
        seed: 123,
        frequency_penalty: 0.5,
        presence_penalty: -0.5,
      }),
      'openai',
    );

    expect(params).toMatchObject({
      temperature: 0.7,
      topP: 0.9,
      topK: 40,
      maxOutputTokens: 256,
      seed: 123,
      frequencyPenalty: 0.5,
      presencePenalty: -0.5,
    });
  });

  it('normalizes a string stop into stopSequences array', () => {
    const { params } = forwardResponseParams(parse({ stop: 'STOP' }), 'openai');

    expect(params.stopSequences).toEqual(['STOP']);
  });

  it('passes through an array stop as stopSequences', () => {
    const { params } = forwardResponseParams(parse({ stop: ['STOP', 'END'] }), 'openai');

    expect(params.stopSequences).toEqual(['STOP', 'END']);
  });

  it('gates previous_response_id under providerOptions.openai for openai', () => {
    const { providerOptions } = forwardResponseParams(
      parse({ previous_response_id: 'resp_prev' }),
      'openai',
    );

    expect(providerOptions).toEqual({ openai: { previousResponseId: 'resp_prev' } });
  });

  it('drops previous_response_id for non-openai providers', () => {
    const { providerOptions } = forwardResponseParams(
      parse({ previous_response_id: 'resp_prev' }),
      'anthropic',
    );

    expect(providerOptions).toEqual({});
  });

  it('maps Group B OpenAI-specific params to providerOptions.openai', () => {
    const { providerOptions } = forwardResponseParams(
      parse({
        previous_response_id: 'resp_prev',
        user: 'user-1',
        metadata: { k: 'v' },
        store: true,
        parallel_tool_calls: false,
        truncation: 'auto',
        service_tier: 'flex',
        include: ['file_search_call.results'],
        prompt_cache_key: 'ck',
        prompt_cache_retention: '24h',
        safety_identifier: 'sid',
        max_tool_calls: 3,
      }),
      'openai',
    );

    expect(providerOptions.openai).toEqual({
      previousResponseId: 'resp_prev',
      user: 'user-1',
      metadata: { k: 'v' },
      store: true,
      parallelToolCalls: false,
      truncation: 'auto',
      serviceTier: 'flex',
      include: ['file_search_call.results'],
      promptCacheKey: 'ck',
      promptCacheRetention: '24h',
      safetyIdentifier: 'sid',
      maxToolCalls: 3,
    });
  });

  it('omits Group B params entirely for non-openai providers', () => {
    const { providerOptions } = forwardResponseParams(
      parse({ user: 'user-1', store: true, service_tier: 'flex' }),
      'anthropic',
    );

    expect(providerOptions).toEqual({});
  });

  it('leaves providerOptions empty when no OpenAI params are present', () => {
    const { providerOptions } = forwardResponseParams(parse({ temperature: 0.5 }), 'openai');

    expect(providerOptions).toEqual({});
  });
});

describe('responses schema validation', () => {
  it('accepts valid penalty ranges and a string stop', () => {
    const parsed = parseResponsesRequest({
      model: 'x',
      input: 'hi',
      frequency_penalty: 2,
      presence_penalty: -2,
      stop: 'STOP',
    });

    expect(parsed.frequency_penalty).toBe(2);
    expect(parsed.stop).toBe('STOP');
  });

  it('accepts an array stop', () => {
    const parsed = parseResponsesRequest({ model: 'x', input: 'hi', stop: ['A', 'B'] });

    expect(parsed.stop).toEqual(['A', 'B']);
  });

  it('rejects out-of-range frequency_penalty', () => {
    expect(() =>
      parseResponsesRequest({ model: 'x', input: 'hi', frequency_penalty: 3 }),
    ).toThrow();
  });

  it('rejects an invalid truncation enum', () => {
    expect(() => parseResponsesRequest({ model: 'x', input: 'hi', truncation: 'nope' })).toThrow();
  });

  it('rejects an invalid service_tier enum', () => {
    expect(() =>
      parseResponsesRequest({ model: 'x', input: 'hi', service_tier: 'turbo' }),
    ).toThrow();
  });
});

describe('responsesRoute param forwarding (non-streaming)', () => {
  const openaiApp = (doGenerate: Mock<LanguageModelV4['doGenerate']>) =>
    createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

  const anthropicApp = (doGenerate: Mock<LanguageModelV4['doGenerate']>) =>
    createApp({
      registry: {
        anthropic: new MockProviderV4({
          languageModels: { 'claude-sonnet-4': new MockLanguageModelV4({ doGenerate }) },
        }),
      } as unknown as ProviderRegistry,
    });

  const okGenerate = () => mockDoGenerate();

  it('forwards Group A params to the model call', async () => {
    const doGenerate = okGenerate();
    const res = await openaiApp(doGenerate).request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: 'hi',
        temperature: 0.4,
        top_p: 0.8,
        top_k: 20,
        seed: 7,
        frequency_penalty: 0.3,
        presence_penalty: 0.2,
        stop: 'STOP',
      }),
    });

    expect(res.status).toBe(200);

    const call = firstCallOptions(doGenerate);

    expect(call).toMatchObject({
      temperature: 0.4,
      topP: 0.8,
      topK: 20,
      seed: 7,
      frequencyPenalty: 0.3,
      presencePenalty: 0.2,
      stopSequences: ['STOP'],
    });
  });

  it('forwards Group B params under providerOptions.openai for openai', async () => {
    const doGenerate = okGenerate();
    const res = await openaiApp(doGenerate).request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: 'hi',
        previous_response_id: 'resp_prev',
        user: 'user-1',
        store: false,
        truncation: 'disabled',
        service_tier: 'priority',
        max_tool_calls: 2,
      }),
    });

    expect(res.status).toBe(200);

    const call = firstCallOptions(doGenerate);

    expect(call.providerOptions).toMatchObject({
      openai: {
        previousResponseId: 'resp_prev',
        user: 'user-1',
        store: false,
        truncation: 'disabled',
        serviceTier: 'priority',
        maxToolCalls: 2,
      },
    });
  });

  it('does not forward previous_response_id to non-openai providerOptions', async () => {
    const doGenerate = okGenerate();
    const res = await anthropicApp(doGenerate).request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'anthropic/claude-sonnet-4',
        input: 'hi',
        previous_response_id: 'resp_prev',
        user: 'user-1',
      }),
    });

    expect(res.status).toBe(200);

    const call = firstCallOptions(doGenerate);

    expect(call.providerOptions ?? {}).toEqual({});
  });
});

describe('responsesRoute param forwarding (streaming)', () => {
  const streamModel = () =>
    mockDoStream([
      { type: 'text-start', id: 'txt_1' },
      { type: 'text-delta', id: 'txt_1', delta: 'hi' },
      { type: 'text-end', id: 'txt_1' },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: v4Usage(1, 1) },
    ]);

  it('forwards Group A + Group B params identically in the streaming path', async () => {
    const doStream = streamModel();
    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doStream }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: 'hi',
        stream: true,
        temperature: 0.4,
        top_k: 20,
        stop: ['STOP'],
        previous_response_id: 'resp_prev',
        service_tier: 'flex',
      }),
    });

    expect(res.status).toBe(200);

    const call = firstCallOptions(doStream);

    expect(call).toMatchObject({ temperature: 0.4, topK: 20, stopSequences: ['STOP'] });
    expect(call.providerOptions).toMatchObject({
      openai: { previousResponseId: 'resp_prev', serviceTier: 'flex' },
    });
  });

  it('gates previous_response_id off non-openai providers in the streaming path', async () => {
    const doStream = streamModel();
    const app = createApp({
      registry: {
        anthropic: new MockProviderV4({
          languageModels: { 'claude-sonnet-4': new MockLanguageModelV4({ doStream }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'anthropic/claude-sonnet-4',
        input: 'hi',
        stream: true,
        previous_response_id: 'resp_prev',
      }),
    });

    expect(res.status).toBe(200);

    const call = firstCallOptions(doStream);

    expect(call.providerOptions ?? {}).toEqual({});
  });

  it('echoes previous_response_id into the streamed response envelope regardless of provider gating', async () => {
    const doStream = streamModel();
    const app = createApp({
      registry: {
        openai: new MockProviderV4({
          languageModels: { 'gpt-6-luna': new MockLanguageModelV4({ doStream }) },
        }),
      } as unknown as ProviderRegistry,
    });

    const res = await app.request('/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'openai/gpt-6-luna',
        input: 'hi',
        stream: true,
        previous_response_id: 'resp_prev',
      }),
    });

    expect(res.status).toBe(200);

    const text = await res.text();

    expect(text).toContain('"previous_response_id":"resp_prev"');
  });
});
