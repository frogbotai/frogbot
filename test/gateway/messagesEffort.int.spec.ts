import type { LanguageModelV4, LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';

import { createApp } from '../../packages/gateway/src/app.js';
import type { ProviderRegistry } from '../../packages/gateway/src/providers/registry.js';
import { postJson } from '../__helpers/gateway/post-json.js';
import { finish, mockUsage } from './mockModel.js';

function createRecordingModel(
  onCall: (options: LanguageModelV4CallOptions) => void,
): LanguageModelV4 {
  const usage = mockUsage({
    inputTokens: { total: 5, noCache: 5 },
    outputTokens: { total: 4, text: 4 },
  });

  return {
    specificationVersion: 'v4',
    provider: 'mock',
    modelId: 'mock-model',
    get supportedUrls() {
      return Promise.resolve({});
    },
    doGenerate: (options: LanguageModelV4CallOptions) => {
      onCall(options);

      return Promise.resolve({
        content: [{ type: 'text' as const, text: '{}' }],
        finishReason: finish('stop'),
        usage,
        warnings: [],
        response: { id: 'r', modelId: 'mock-model', timestamp: new Date('2026-01-01T00:00:00Z') },
      });
    },
    doStream: (options: LanguageModelV4CallOptions) => {
      onCall(options);

      return Promise.resolve({ stream: new ReadableStream() });
    },
  };
}

async function postMessages(provider: string, body: Record<string, unknown>) {
  let callOptions: LanguageModelV4CallOptions | undefined;
  const fakeProvider = {
    languageModel: () =>
      createRecordingModel((options) => {
        callOptions = options;
      }),
  };

  const app = createApp({ registry: { [provider]: fakeProvider } as ProviderRegistry });

  const { status } = await postJson(app, '/v1/messages', {
    max_tokens: 1024,
    messages: [{ role: 'user', content: 'think hard' }],
    ...body,
  });

  const providerOptions = callOptions?.providerOptions as
    Record<string, Record<string, unknown>> | undefined;

  return {
    status,
    options: providerOptions?.[provider],
    responseFormat: callOptions?.responseFormat,
  };
}

describe('/v1/messages output_config.effort reaches the model', () => {
  it('sends xhigh as adaptive thinking with effort on Anthropic', async () => {
    const { status, options } = await postMessages('anthropic', {
      model: 'anthropic/claude-sonnet-5-5',
      output_config: { effort: 'xhigh' },
    });

    expect(status).toBe(200);
    expect(options).toMatchObject({
      thinking: { type: 'adaptive', display: 'summarized' },
      effort: 'xhigh',
    });
  });

  it('sends xhigh as adaptive reasoningConfig with maxReasoningEffort on Bedrock', async () => {
    const { status, options } = await postMessages('bedrock', {
      model: 'bedrock/us.anthropic.claude-haiku-5-5',
      output_config: { effort: 'xhigh' },
    });

    expect(status).toBe(200);
    expect(options).toMatchObject({
      reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort: 'xhigh' },
    });
  });

  it('keeps the caller thinking and adds the effort on Anthropic', async () => {
    const { status, options } = await postMessages('anthropic', {
      model: 'anthropic/claude-sonnet-5-5',
      thinking: { type: 'adaptive', display: 'omitted' },
      output_config: { effort: 'max' },
    });

    expect(status).toBe(200);
    expect(options).toMatchObject({
      thinking: { type: 'adaptive', display: 'omitted' },
      effort: 'max',
    });
  });

  it('keeps the caller thinking and adds maxReasoningEffort on Bedrock', async () => {
    const { status, options } = await postMessages('bedrock', {
      model: 'bedrock/us.anthropic.claude-haiku-5-5',
      thinking: { type: 'disabled' },
      output_config: { effort: 'low' },
    });

    expect(status).toBe(200);
    expect(options).toMatchObject({
      reasoningConfig: { type: 'disabled', maxReasoningEffort: 'low' },
    });
  });

  it('computes a thinking budget from the effort on a manual Claude model', async () => {
    const { status, options } = await postMessages('anthropic', {
      model: 'anthropic/claude-sonnet-4-5',
      max_tokens: 10_000,
      output_config: { effort: 'high' },
    });

    expect(status).toBe(200);
    expect(options).toMatchObject({ thinking: { type: 'enabled', budgetTokens: 8000 } });
  });

  it('forwards the effort to a non-Claude model as reasoningEffort', async () => {
    const { status, options } = await postMessages('openai', {
      model: 'openai/gpt-5.2',
      output_config: { effort: 'high' },
    });

    expect(status).toBe(200);
    expect(options).toMatchObject({ reasoningEffort: 'high' });
  });

  it('keeps output_format when the request also sets an effort', async () => {
    const schema = { type: 'object', properties: { city: { type: 'string' } } };

    const { status, responseFormat } = await postMessages('anthropic', {
      model: 'anthropic/claude-sonnet-5-5',
      output_config: { effort: 'high' },
      output_format: { type: 'json_schema', schema },
    });

    expect(status).toBe(200);
    expect(responseFormat).toMatchObject({ type: 'json', schema });
  });

  it('rejects an effort outside the documented values', async () => {
    const { status } = await postMessages('anthropic', {
      model: 'anthropic/claude-sonnet-5-5',
      output_config: { effort: 'extreme' },
    });

    expect(status).toBe(400);
  });
});
