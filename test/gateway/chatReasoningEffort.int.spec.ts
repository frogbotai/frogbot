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
        content: [{ type: 'text' as const, text: 'ok' }],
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

function makeApp(providerName: string, onCall: (o: LanguageModelV4CallOptions) => void) {
  const fakeProvider = { languageModel: () => createRecordingModel(onCall) };
  const registry = { [providerName]: fakeProvider } as ProviderRegistry;

  return createApp({ registry });
}

describe('chat reasoning_effort reaches the model — G39/PR3', () => {
  it('forwards reasoning_effort:high as providerOptions.openai.reasoningEffort', async () => {
    let callOptions: LanguageModelV4CallOptions | undefined;
    const app = makeApp('openai', (o) => {
      callOptions = o;
    });

    const { status } = await postJson(app, '/v1/chat/completions', {
      model: 'openai/gpt-5.2',
      messages: [{ role: 'user', content: 'think hard' }],
      reasoning_effort: 'high',
    });

    expect(status).toBe(200);

    const openai = (
      callOptions?.providerOptions as Record<string, Record<string, unknown>> | undefined
    )?.['openai'];

    expect(openai?.['reasoningEffort']).toBe('high');
  });

  it('forwards reasoning_effort:high on a Claude model as providerOptions.anthropic.thinking', async () => {
    let callOptions: LanguageModelV4CallOptions | undefined;
    const app = makeApp('anthropic', (o) => {
      callOptions = o;
    });

    const { status } = await postJson(app, '/v1/chat/completions', {
      model: 'anthropic/claude-sonnet-4',
      messages: [{ role: 'user', content: 'think hard' }],
      reasoning_effort: 'high',
      max_tokens: 10_000,
    });

    expect(status).toBe(200);

    const anthropic = (
      callOptions?.providerOptions as Record<string, Record<string, unknown>> | undefined
    )?.['anthropic'];

    expect(anthropic?.['thinking']).toEqual({ type: 'enabled', budgetTokens: 8000 });
  });

  it('forwards reasoning_effort:high on a Vertex Gemini model as vertex.thinkingConfig', async () => {
    let callOptions: LanguageModelV4CallOptions | undefined;
    const app = makeApp('vertex', (o) => {
      callOptions = o;
    });

    const { status } = await postJson(app, '/v1/chat/completions', {
      model: 'vertex/gemini-2.5-pro',
      messages: [{ role: 'user', content: 'think hard' }],
      reasoning_effort: 'high',
      max_tokens: 10_000,
    });

    expect(status).toBe(200);

    const vertex = (
      callOptions?.providerOptions as Record<string, Record<string, unknown>> | undefined
    )?.['vertex'];

    expect(vertex?.['thinkingConfig']).toEqual({ thinkingBudget: 8000, includeThoughts: true });
  });

  it('forwards Responses reasoning.effort on a Claude model as anthropic.thinking', async () => {
    let callOptions: LanguageModelV4CallOptions | undefined;
    const app = makeApp('anthropic', (o) => {
      callOptions = o;
    });

    const { status } = await postJson(app, '/v1/responses', {
      model: 'anthropic/claude-sonnet-4',
      input: 'think hard',
      reasoning: { effort: 'high' },
      max_output_tokens: 10_000,
    });

    expect(status).toBe(200);

    const anthropic = (
      callOptions?.providerOptions as Record<string, Record<string, unknown>> | undefined
    )?.['anthropic'];

    expect(anthropic?.['thinking']).toEqual({ type: 'enabled', budgetTokens: 8000 });
  });

  function optionsFor(callOptions: LanguageModelV4CallOptions | undefined, namespace: string) {
    return (callOptions?.providerOptions as Record<string, Record<string, unknown>> | undefined)?.[
      namespace
    ];
  }

  const adaptiveCases = [
    {
      provider: 'anthropic',
      model: 'anthropic/claude-sonnet-5-5',
      expected: { thinking: { type: 'adaptive', display: 'summarized' }, effort: 'high' },
    },
    {
      provider: 'bedrock',
      model: 'bedrock/us.anthropic.claude-haiku-5-5',
      expected: {
        reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort: 'high' },
      },
    },
  ];

  for (const { provider, model, expected } of adaptiveCases) {
    it(`sends adaptive thinking for chat reasoning_effort on ${model}`, async () => {
      let callOptions: LanguageModelV4CallOptions | undefined;
      const app = makeApp(provider, (o) => {
        callOptions = o;
      });

      const { status } = await postJson(app, '/v1/chat/completions', {
        model,
        messages: [{ role: 'user', content: 'think hard' }],
        reasoning_effort: 'high',
      });

      expect(status).toBe(200);
      expect(optionsFor(callOptions, provider)).toMatchObject(expected);
    });

    it(`sends adaptive thinking for Responses reasoning.effort on ${model}`, async () => {
      let callOptions: LanguageModelV4CallOptions | undefined;
      const app = makeApp(provider, (o) => {
        callOptions = o;
      });

      const { status } = await postJson(app, '/v1/responses', {
        model,
        input: 'think hard',
        reasoning: { effort: 'high' },
      });

      expect(status).toBe(200);
      expect(optionsFor(callOptions, provider)).toMatchObject(expected);
    });
  }
});
