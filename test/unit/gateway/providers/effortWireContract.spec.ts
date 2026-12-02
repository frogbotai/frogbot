import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_MODEL_CATALOG } from '../../../../packages/gateway/src/providers/catalog.data.js';
import type { ModelCatalogEntry } from '../../../../packages/gateway/src/providers/catalog.js';
import { claudeInfo } from '../../../../packages/gateway/src/providers/reasoning.js';
import { isVertexAnthropicModel } from '../../../../packages/gateway/src/providers/vertex/models.js';
import { unsupportedWarnings } from '../../../__helpers/gateway/warnings.js';
import { createWireApp } from './wireApp.js';

const PROVIDERS = [
  'anthropic',
  'bedrock',
  'cerebras',
  'cohere',
  'deepinfra',
  'fireworks',
  'google',
  'groq',
  'mistral',
  'openai',
  'perplexity',
  'togetherai',
  'xai',
  'vertex',
] as const;

const CLAUDE_PROVIDERS = new Set<string>(['anthropic', 'bedrock', 'vertex']);
const MAX_TOKENS = 16_000;

type Provider = (typeof PROVIDERS)[number];

type Route = 'chat' | 'responses' | 'messages adaptive' | 'messages effort';

type Case = { provider: Provider; model: string; route: Route };

const isClaude = (id: string) => id.includes('claude') || id.includes('anthropic.');

function newest(entries: ModelCatalogEntry[]): ModelCatalogEntry | undefined {
  return entries.toSorted((a, b) => (b.created ?? '').localeCompare(a.created ?? ''))[0];
}

function modelsFor(provider: Provider): string[] {
  const entries = [...DEFAULT_MODEL_CATALOG.values()].filter(
    (entry) =>
      entry.id.startsWith(`${provider}/`) &&
      entry.operations.includes('chat.completions') &&
      (entry.capabilities.reasoningOptions?.length ?? 0) > 0,
  );

  const manualClaude = CLAUDE_PROVIDERS.has(provider)
    ? newest(entries.filter((entry) => isClaude(entry.id) && claudeInfo(entry.id).manual))
    : undefined;

  return [newest(entries), manualClaude].flatMap((entry) => (entry ? [entry.id] : []));
}

const CASES: Case[] = PROVIDERS.flatMap((provider) =>
  modelsFor(provider).flatMap((model) =>
    (isClaude(model)
      ? (['chat', 'responses', 'messages adaptive', 'messages effort'] as const)
      : (['chat', 'responses'] as const)
    ).map((route) => ({ provider, model, route })),
  ),
);

const PROMPT = [{ role: 'user', content: 'hi' }];

function request(testCase: Case): { path: string; body: Record<string, unknown> } {
  const { model, route } = testCase;

  if (route === 'chat') {
    return {
      path: '/v1/chat/completions',
      body: { model, messages: PROMPT, max_tokens: MAX_TOKENS, reasoning_effort: 'high' },
    };
  }

  if (route === 'responses') {
    return {
      path: '/v1/responses',
      body: { model, input: 'hi', max_output_tokens: MAX_TOKENS, reasoning: { effort: 'high' } },
    };
  }

  return {
    path: '/v1/messages',
    body: {
      model,
      messages: PROMPT,
      max_tokens: MAX_TOKENS,
      ...(route === 'messages adaptive'
        ? { thinking: { type: 'adaptive' } }
        : { output_config: { effort: 'high' } }),
    },
  };
}

function reasoningField(testCase: Case): string[] {
  const { provider, model, route } = testCase;

  if (isClaude(model)) {
    const manual = claudeInfo(model).manual;
    const anthropicBody = provider !== 'bedrock';

    if (route === 'messages adaptive') {
      return anthropicBody
        ? ['thinking', 'type']
        : ['additionalModelRequestFields', 'thinking', 'type'];
    }

    if (manual) {
      return anthropicBody
        ? ['thinking', 'budget_tokens']
        : ['additionalModelRequestFields', 'thinking', 'budget_tokens'];
    }

    return anthropicBody
      ? ['output_config', 'effort']
      : ['additionalModelRequestFields', 'output_config', 'effort'];
  }

  if (provider === 'google' || provider === 'vertex') {
    return ['generationConfig', 'thinkingConfig'];
  }

  if (provider === 'bedrock') {
    return model.includes('.openai.')
      ? ['additionalModelRequestFields', 'reasoning', 'effort']
      : ['additionalModelRequestFields', 'reasoning_config'];
  }

  if (provider === 'cohere') return ['thinking'];
  if (provider === 'openai' || provider === 'xai') return ['reasoning', 'effort'];

  return ['reasoning_effort'];
}

function at(body: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (value, key) =>
      value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
    body,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reasoning effort wire contract', () => {
  it('covers every provider that has a reasoning model in the catalog', () => {
    const covered = new Set(CASES.map((testCase) => testCase.provider));

    expect(PROVIDERS.filter((provider) => !covered.has(provider))).toEqual(['perplexity']);
    expect(CASES.some((testCase) => isVertexAnthropicModel(testCase.model))).toBe(true);
  });

  it.each(CASES)('$provider $model $route', async (testCase) => {
    const wire = createWireApp([testCase.provider]);
    const { path, body } = request(testCase);

    const response = await wire.app.request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, stream: true }),
    });

    const text = await response.text();

    expect(response.status, text).toBe(200);
    expect(wire.requests).toHaveLength(1);
    expect(wire.warnings, 'afterUpstream ran once').toHaveLength(1);

    const upstream = wire.requests[0]?.body;
    const field = reasoningField(testCase);

    expect(at(upstream, field), `${field.join('.')} in ${JSON.stringify(upstream)}`).toBeDefined();
    expect(unsupportedWarnings(wire.warnings[0])).toEqual([]);
    expect(upstream).toMatchSnapshot();
  });
});
