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

const isMantle = (id: string) =>
  DEFAULT_MODEL_CATALOG.get(id)?.sdk?.npm === '@ai-sdk/amazon-bedrock/mantle';

const NOVA_HIGH_REASONING_DROPS_MAX_TOKENS = (warning: unknown, model: string) =>
  model.includes('amazon.nova-') &&
  (warning as { feature?: unknown }).feature === 'maxOutputTokens';

function wireFamily(id: string): string {
  if (id.includes('gpt-oss')) return 'gpt-oss';
  if (/[/.]openai\./.test(id)) return 'openai';
  if (id.includes('gemma')) return 'gemma';
  if (id.includes('amazon.nova-')) return 'nova';

  return '';
}

const sendsNothing = (testCase: Case) =>
  testCase.provider === 'bedrock' &&
  !isMantle(testCase.model) &&
  wireFamily(testCase.model) === '' &&
  (DEFAULT_MODEL_CATALOG.get(testCase.model)?.capabilities.reasoningOptions ?? []).every(
    (option) => option.type === 'toggle',
  );

function newest(entries: ModelCatalogEntry[]): ModelCatalogEntry | undefined {
  return [...entries].sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''))[0];
}

function modelsFor(provider: Provider): string[] {
  const entries = [...DEFAULT_MODEL_CATALOG.values()].filter(
    (entry) =>
      entry.id.startsWith(`${provider}/`) &&
      entry.status !== 'deprecated' &&
      entry.operations.includes('chat.completions') &&
      (entry.capabilities.reasoningOptions?.length ?? 0) > 0,
  );

  const claude = CLAUDE_PROVIDERS.has(provider)
    ? entries.filter((entry) => isClaude(entry.id))
    : [];

  const shapes = new Map<string, ModelCatalogEntry[]>();

  for (const entry of entries.filter((candidate) => !isClaude(candidate.id))) {
    const shape = [
      entry.sdk?.npm ?? '',
      wireFamily(entry.id),
      ...(entry.capabilities.reasoningOptions ?? []).map((option) => option.type).sort(),
    ].join(' ');

    shapes.set(shape, [...(shapes.get(shape) ?? []), entry]);
  }

  const models = [
    newest(entries),
    ...[...shapes.values()].map(newest),
    newest(claude.filter((entry) => !claudeInfo(entry.id).manual)),
    newest(claude.filter((entry) => claudeInfo(entry.id).manual)),
  ].flatMap((entry) => (entry ? [entry.id] : []));

  return [...new Set(models)];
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

  if (provider === 'bedrock' && isMantle(model)) return ['reasoning', 'effort'];

  if (provider === 'bedrock') {
    if (model.includes('gpt-oss')) return ['additionalModelRequestFields', 'reasoning_effort'];

    return model.includes('.openai.')
      ? ['additionalModelRequestFields', 'reasoning', 'effort']
      : ['additionalModelRequestFields', 'reasoningConfig'];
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
  it('covers every provider with a reasoning model, and both Claude kinds on Claude hosts', () => {
    const covered = new Set(CASES.map((testCase) => testCase.provider));
    const claudeModels = (provider: string) =>
      CASES.filter((testCase) => testCase.provider === provider && isClaude(testCase.model));

    expect(
      PROVIDERS.filter((provider) => provider !== 'perplexity' && !covered.has(provider)),
    ).toEqual([]);

    for (const provider of CLAUDE_PROVIDERS) {
      const manual = claudeModels(provider).map((testCase) => claudeInfo(testCase.model).manual);

      expect(new Set(manual), provider).toEqual(new Set([true, false]));
    }

    expect(CASES.some((testCase) => isVertexAnthropicModel(testCase.model))).toBe(true);
  });

  it.each(CASES.map((testCase) => [`${testCase.model} ${testCase.route}`, testCase] as const))(
    '%s',
    async (_, testCase) => {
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

      const nothing = sendsNothing(testCase);
      const sent = at(upstream, nothing ? ['additionalModelRequestFields'] : field);

      expect(
        sent === undefined,
        `${nothing ? 'no request fields' : field.join('.')} in ${JSON.stringify(upstream)}`,
      ).toBe(nothing);

      expect(
        unsupportedWarnings(wire.warnings[0]).filter(
          (warning) => !NOVA_HIGH_REASONING_DROPS_MAX_TOKENS(warning, testCase.model),
        ),
      ).toEqual([]);
      expect(upstream).toMatchSnapshot();
    },
  );
});
