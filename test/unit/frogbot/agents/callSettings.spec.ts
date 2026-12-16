import { canonicalizeModelId, DEFAULT_MODEL_CATALOG } from '@frogbotai/gateway';
import { describe, expect, it } from 'vitest';

import { agentCallSettings } from '../../../../packages/frogbot/src/agents/callSettings.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';

const config = {
  providers: {
    bedrock: true,
    local: {
      type: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      models: [
        { id: 'capped', mode: 'chat', limit: { context: 64_000, output: 16_000 } },
        { id: 'open', mode: 'chat', limit: { context: 64_000 } },
      ],
    },
  },
  routers: {},
} as unknown as SanitizedAIConfig;

const built = { openai: { promptCacheKey: 'chat:chat-1' } };

describe('agentCallSettings', () => {
  it('sends only the built provider options when the agent has no call settings', () => {
    expect(
      agentCallSettings({ agent: {}, config, model: 'local/capped', providerOptions: built }),
    ).toEqual({ providerOptions: built });
  });

  it('sends every setting the agent sets', () => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 8_000, temperature: 0.2, topP: 0.9, stopSequences: ['END'] },
        config,
        model: 'local/open',
        providerOptions: built,
      }),
    ).toEqual({
      maxOutputTokens: 8_000,
      temperature: 0.2,
      topP: 0.9,
      stopSequences: ['END'],
      providerOptions: built,
    });
  });

  it.each([
    ['local/capped', 16_000],
    ['local/open', 32_000],
    ['local/unlisted', 32_000],
  ])('lowers maxOutputTokens to the output limit of %s', (model, expected) => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 32_000 },
        config,
        model,
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(expected);
  });

  it('keeps a setting under the model limit unchanged', () => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 1_000 },
        config,
        model: 'local/capped',
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(1_000);
  });

  it('lowers maxOutputTokens to the catalog output limit of a built-in model', () => {
    const model = 'bedrock/us.anthropic.claude-sonnet-5-5';
    const limit = DEFAULT_MODEL_CATALOG.get(canonicalizeModelId(model))?.context.output;

    expect(limit).toBeTypeOf('number');
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 10_000_000 },
        config,
        model,
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(limit);
  });

  it.each([
    ['bedrock', { bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 4_000 } } }],
    ['anthropic', { anthropic: { thinking: { type: 'enabled', budgetTokens: 4_000 } } }],
  ])('leaves room for a %s thinking budget under the model limit', (_, providerOptions) => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 32_000 },
        config,
        model: 'local/capped',
        providerOptions,
      }).maxOutputTokens,
    ).toBe(12_000);
  });

  it("leaves room for a thinking budget set in the agent's own provider options", () => {
    expect(
      agentCallSettings({
        agent: {
          maxOutputTokens: 32_000,
          providerOptions: {
            bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 6_000 } },
          },
        },
        config,
        model: 'local/capped',
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(10_000);
  });

  it('keeps the full setting under a thinking budget on a model with no known limit', () => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 32_000 },
        config,
        model: 'local/open',
        providerOptions: { bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 4_000 } } },
      }).maxOutputTokens,
    ).toBe(32_000);
  });

  it("merges the agent's provider options under the built ones, the built ones winning", () => {
    expect(
      agentCallSettings({
        agent: {
          providerOptions: {
            bedrock: {
              additionalModelRequestFields: { top_k: 40 },
              reasoningConfig: { type: 'disabled' },
            },
            openai: { serviceTier: 'flex', promptCacheKey: 'mine' },
          },
        },
        config,
        model: 'local/open',
        providerOptions: {
          bedrock: { reasoningConfig: { type: 'adaptive' } },
          openai: { promptCacheKey: 'chat:chat-1' },
        },
      }).providerOptions,
    ).toEqual({
      bedrock: {
        additionalModelRequestFields: { top_k: 40 },
        reasoningConfig: { type: 'adaptive' },
      },
      openai: { serviceTier: 'flex', promptCacheKey: 'chat:chat-1' },
    });
  });
});
