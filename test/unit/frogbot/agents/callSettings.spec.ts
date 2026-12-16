import { canonicalizeModelId, DEFAULT_MODEL_CATALOG } from '@frogbotai/gateway';
import { describe, expect, it } from 'vitest';

import { agentCallSettings } from '../../../../packages/frogbot/src/agents/callSettings.js';
import {
  resolveModelOutputLimit,
  resolveModelReasoning,
} from '../../../../packages/frogbot/src/ai/reasoning.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';

const config = {
  providers: {
    anthropic: true,
    bedrock: true,
    openai: true,
    vercel: true,
    vertex: true,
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

  const bedrockThinking = {
    bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 4_000 } },
  };

  const anthropicThinking = {
    anthropic: { thinking: { type: 'enabled', budgetTokens: 4_000 } },
  };

  it.each([
    ['bedrock/us.anthropic.claude-haiku-5-5', bedrockThinking],
    ['anthropic/claude-sonnet-5-5', anthropicThinking],
    ['vertex/claude-fable-5-2', anthropicThinking],
  ])('leaves room for the thinking budget %s reads under the model limit', (model, built) => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 200_000 },
        config,
        model,
        providerOptions: built,
      }).maxOutputTokens,
    ).toBe(124_000);
  });

  it("leaves room for a thinking budget set in the agent's own provider options", () => {
    expect(
      agentCallSettings({
        agent: {
          maxOutputTokens: 200_000,
          providerOptions: {
            bedrock: { reasoningConfig: { type: 'enabled', budgetTokens: 6_000 } },
          },
        },
        config,
        model: 'bedrock/us.anthropic.claude-haiku-5-5',
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(122_000);
  });

  it.each([
    ['openai/gpt-6-sol', anthropicThinking, 128_000],
    ['bedrock/us.anthropic.claude-haiku-5-5', anthropicThinking, 128_000],
    ['anthropic/claude-sonnet-5-5', bedrockThinking, 128_000],
    ['local/capped', anthropicThinking, 16_000],
  ])('ignores a thinking budget %s does not read', (model, own, expected) => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 200_000, providerOptions: own },
        config,
        model,
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(expected);
  });

  it.each([
    ['anthropic/claude-sonnet-5-5', 'anthropic', 'thinking', 128_000],
    ['anthropic/claude-sonnet-5-5', 'anthropic', 'thinking', 127_500],
    ['bedrock/us.anthropic.claude-haiku-5-5', 'bedrock', 'reasoningConfig', 300_000],
  ])(
    "lowers the agent's own budget on %s to half the limit when it leaves the reply under 1,024 tokens (budget %s.%s %d)",
    (model, key, field, budgetTokens) => {
      const settings = agentCallSettings({
        agent: {
          maxOutputTokens: 200_000,
          providerOptions: { [key]: { [field]: { type: 'enabled', budgetTokens } } },
        },
        config,
        model,
        providerOptions: {},
      });

      expect(settings.maxOutputTokens).toBe(64_000);
      expect(settings.providerOptions[key]?.[field]).toEqual({
        type: 'enabled',
        budgetTokens: 64_000,
      });
    },
  );

  it('lowers an oversized budget when the agent sets no maxOutputTokens', () => {
    const settings = agentCallSettings({
      agent: {
        providerOptions: {
          anthropic: { thinking: { type: 'enabled', budgetTokens: 128_000 } },
        },
      },
      config,
      model: 'anthropic/claude-sonnet-5-5',
      providerOptions: {},
    });

    expect(settings.maxOutputTokens).toBeUndefined();
    expect(settings.providerOptions.anthropic?.thinking).toEqual({
      type: 'enabled',
      budgetTokens: 64_000,
    });
  });

  it('does not raise the cap for a negative budget', () => {
    expect(
      agentCallSettings({
        agent: {
          maxOutputTokens: 500_000,
          providerOptions: { anthropic: { thinking: { type: 'enabled', budgetTokens: -5_000 } } },
        },
        config,
        model: 'anthropic/claude-sonnet-5-5',
        providerOptions: {},
      }).maxOutputTokens,
    ).toBe(128_000);
  });

  it('keeps a budget that leaves the reply at least 1,024 tokens', () => {
    const settings = agentCallSettings({
      agent: {
        maxOutputTokens: 200_000,
        providerOptions: {
          anthropic: { thinking: { type: 'enabled', budgetTokens: 126_976 } },
        },
      },
      config,
      model: 'anthropic/claude-sonnet-5-5',
      providerOptions: {},
    });

    expect(settings.maxOutputTokens).toBe(1_024);
    expect(settings.providerOptions.anthropic?.thinking).toEqual({
      type: 'enabled',
      budgetTokens: 126_976,
    });
  });

  it('does not count a budget left behind on disabled thinking', () => {
    expect(
      agentCallSettings({
        agent: {
          maxOutputTokens: 200_000,
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 4_000 } },
          },
        },
        config,
        model: 'anthropic/claude-sonnet-5-5',
        providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
      }).maxOutputTokens,
    ).toBe(128_000);
  });

  it.each([
    ['anthropic/claude-sonnet-5-5', 'anthropic', 'thinking'],
    ['bedrock/us.anthropic.claude-haiku-5-5', 'bedrock', 'reasoningConfig'],
  ])('does not count a budget left behind under adaptive thinking on %s', (model, key, field) => {
    expect(
      agentCallSettings({
        agent: {
          maxOutputTokens: 200_000,
          providerOptions: { [key]: { [field]: { type: 'enabled', budgetTokens: 16_000 } } },
        },
        config,
        model,
        providerOptions: { [key]: { [field]: { type: 'adaptive' } } },
      }).maxOutputTokens,
    ).toBe(128_000);
  });

  it('keeps the full setting under a thinking budget on a model with no known limit', () => {
    expect(
      agentCallSettings({
        agent: { maxOutputTokens: 32_000 },
        config,
        model: 'local/open',
        providerOptions: bedrockThinking,
      }).maxOutputTokens,
    ).toBe(32_000);
  });

  it('sends the setting unchanged to a model whose catalog output limit is 0', () => {
    const model = 'vercel/scaledown/toolcall';

    expect(resolveModelOutputLimit({ config, model })).toBeUndefined();
    expect(
      agentCallSettings({ agent: { maxOutputTokens: 8_000 }, config, model, providerOptions: {} })
        .maxOutputTokens,
    ).toBe(8_000);
  });

  it.each([
    'bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0',
    'bedrock/us.anthropic.claude-haiku-5-5',
  ])("keeps the agent's nested Bedrock fields when Off is picked on %s", (model) => {
    const none = resolveModelReasoning({ config, model }).find((v) => v.key === 'none')!;

    expect(
      agentCallSettings({
        agent: { providerOptions: { bedrock: { additionalModelRequestFields: { top_k: 40 } } } },
        config,
        model,
        providerOptions: none.providerOptions,
      }).providerOptions.bedrock?.additionalModelRequestFields,
    ).toEqual({ thinking: { type: 'disabled' }, top_k: 40 });
  });

  it("folds the agent's amazonBedrock options into bedrock, under the built ones", () => {
    expect(
      agentCallSettings({
        agent: {
          maxOutputTokens: 200_000,
          providerOptions: {
            amazonBedrock: {
              additionalModelRequestFields: { top_k: 40 },
              reasoningConfig: { type: 'enabled', budgetTokens: 6_000 },
            },
          },
        },
        config,
        model: 'bedrock/us.anthropic.claude-haiku-5-5',
        providerOptions: {
          bedrock: { additionalModelRequestFields: { thinking: { type: 'disabled' } } },
        },
      }),
    ).toEqual({
      maxOutputTokens: 122_000,
      providerOptions: {
        bedrock: {
          additionalModelRequestFields: { thinking: { type: 'disabled' }, top_k: 40 },
          reasoningConfig: { type: 'enabled', budgetTokens: 6_000 },
        },
      },
    });
  });

  it("lets the agent's own options win over the model's default reasoning", () => {
    expect(
      agentCallSettings({
        agent: { providerOptions: { anthropic: { thinking: { type: 'disabled' } } } },
        config,
        model: 'anthropic/claude-sonnet-5-5',
        defaults: { anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } },
        providerOptions: { openai: { promptCacheKey: 'chat:chat-1' } },
      }).providerOptions,
    ).toEqual({
      anthropic: { thinking: { type: 'disabled', display: 'summarized' } },
      openai: { promptCacheKey: 'chat:chat-1' },
    });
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
