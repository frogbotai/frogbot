import type { BedrockProviderOptions } from '@ai-sdk/amazon-bedrock';
import type { AnthropicProviderOptions } from '@ai-sdk/anthropic';
import type { CerebrasLanguageModelChatOptions } from '@ai-sdk/cerebras';
import type { CohereLanguageModelChatOptions } from '@ai-sdk/cohere';
import type { GoogleLanguageModelOptions } from '@ai-sdk/google';
import type { GroqLanguageModelChatOptions } from '@ai-sdk/groq';
import type { MistralLanguageModelChatOptions } from '@ai-sdk/mistral';
import type { OpenAILanguageModelResponsesOptions } from '@ai-sdk/openai';
import type { OpenAICompatibleLanguageModelChatOptions } from '@ai-sdk/openai-compatible';
import type { PerplexityLanguageModelOptions } from '@ai-sdk/perplexity';
import type { JSONObject, SharedV4ProviderOptions } from '@ai-sdk/provider';
import type { XaiLanguageModelResponsesOptions } from '@ai-sdk/xai';

import { DEFAULT_MODEL_CATALOG } from './catalog.data.js';
import type { ModelReasoningOption } from './catalog.js';
import { isVertexAnthropicModel } from './vertex/models.js';

export type ReasoningVariant = {
  key: string;
  label: string;
  providerOptions: SharedV4ProviderOptions;
};

export type ResolveDefaultReasoningArgs = Pick<ResolveReasoningVariantsArgs, 'modelId' | 'options'>;

export type ResolveReasoningVariantsArgs = {
  modelId: string;
  options: readonly ModelReasoningOption[] | undefined;
  outputLimit?: number;
  providerOptionsName?: string;
};

type ReasoningModel = { id: string; outputLimit?: number };

type ReasoningPreset = { key: string; settings: JSONObject; tokens?: number };

type ReasoningProtocol = (model: ReasoningModel, option: ModelReasoningOption) => ReasoningPreset[];

type BudgetOption = Extract<ModelReasoningOption, { type: 'budget_tokens' }>;

const EFFORTS = ['low', 'medium', 'high'] as const;
const MAX_EFFORTS = [...EFFORTS, 'xhigh', 'max'] as const;
const ADAPTIVE_THINKING = { type: 'adaptive', display: 'summarized' } as const;
const ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'thinking'];
const LABELS: Record<string, string> = { none: 'Off', xhigh: 'Extra High', thinking: 'On' };

function effortPresets<Effort extends string>(args: {
  values: readonly string[];
  accepted?: readonly Effort[];
  settings: (effort: Effort) => JSONObject;
}): ReasoningPreset[] {
  const accepted: readonly string[] | undefined = args.accepted;

  return args.values
    .filter(
      (effort): effort is Effort => effort !== 'default' && (accepted?.includes(effort) ?? true),
    )
    .map((effort) => ({ key: effort, settings: args.settings(effort) }));
}

function togglePresets(off: JSONObject, on: JSONObject): ReasoningPreset[] {
  return [
    { key: 'none', settings: off },
    { key: 'thinking', settings: on },
  ];
}

function budgetCeiling(model: ReasoningModel): number {
  return model.outputLimit === undefined ? Infinity : Math.floor(model.outputLimit / 2);
}

function budgetPresets(
  model: ReasoningModel,
  option: BudgetOption,
  settings: (tokens: number) => JSONObject,
): ReasoningPreset[] {
  const ceiling = budgetCeiling(model);
  const maximum = Math.min(option.max ?? ceiling, ceiling);

  if (!Number.isFinite(maximum) || maximum <= 0 || maximum < (option.min ?? 0)) return [];

  const high = Math.max(option.min ?? 0, Math.floor((maximum + 1) / 2));
  const presets = [{ key: 'high', settings: settings(high), tokens: high }];

  if (maximum <= high) return presets;

  return [...presets, { key: 'max', settings: settings(maximum), tokens: maximum }];
}

/**
 * Reads a Claude model ID's family and version. `manual` marks the models that take only
 * `thinking: { type: 'enabled', budgetTokens }` (3.7 and 4.0–4.5); every later model takes
 * adaptive thinking with an effort.
 */
export function claudeInfo(id: string) {
  const familyFirst =
    /(?:claude-)?(opus|sonnet|haiku|fable|mythos)-(\d{1,2})(?!\d)(?:[.-](\d{1,2})(?!\d))?/i.exec(
      id,
    );

  const versionFirst = /claude-(\d{1,2})(?:[.-](\d{1,2}))?-(opus|sonnet|haiku|fable|mythos)/i.exec(
    id,
  );

  const family = (familyFirst?.[1] ?? versionFirst?.[3])?.toLowerCase();
  const major = Number(familyFirst?.[2] ?? versionFirst?.[1]);
  const minor = Number(familyFirst?.[3] ?? versionFirst?.[2] ?? 0);

  return {
    family,
    major,
    minor,
    manual: (major === 3 && minor === 7) || (major === 4 && minor < 6),
    always:
      family === 'fable' || family === 'mythos' || id.toLowerCase().includes('mythos-preview'),
  };
}

/**
 * Maps a cross-provider `reasoning_effort` to the effort an adaptive Claude model accepts:
 * `minimal` becomes `low`, and `none` or an unknown value gives `undefined`.
 */
export function claudeAdaptiveEffort(effort: string): ClaudeEffort | undefined {
  if (effort === 'minimal') return 'low';

  return MAX_EFFORTS.find((value) => value === effort);
}

type ClaudeEffort = (typeof MAX_EFFORTS)[number];

function manualThinking(model: ReasoningModel) {
  const tokens = Math.min(16_000, budgetCeiling(model));

  if (tokens < 1024) return undefined;

  return { type: 'enabled', budgetTokens: tokens } as const;
}

function openaiChat<Effort extends string>(args: {
  accepted?: readonly Effort[];
  settings: (effort: Effort) => JSONObject;
}): ReasoningProtocol {
  return (_, option) => {
    if (option.type !== 'effort') return [];

    return effortPresets({
      values: option.values ?? EFFORTS,
      accepted: args.accepted,
      settings: args.settings,
    });
  };
}

const compatibleChat = openaiChat({
  settings: (effort) =>
    ({ reasoningEffort: effort }) satisfies OpenAICompatibleLanguageModelChatOptions,
});

const openaiResponses: ReasoningProtocol = (_, option) => {
  if (option.type !== 'effort') return [];

  return effortPresets({
    values: option.values ?? ['none', 'minimal', ...EFFORTS, 'xhigh'],
    settings: (effort) =>
      ({
        reasoningEffort: effort,
        reasoningSummary: 'auto',
        include: ['reasoning.encrypted_content'],
        forceReasoning: true,
      }) satisfies OpenAILanguageModelResponsesOptions,
  });
};

const anthropicMessages: ReasoningProtocol = (model, option) => {
  const claude = claudeInfo(model.id);

  if (option.type === 'budget_tokens') {
    return budgetPresets(
      model,
      option,
      (tokens) =>
        ({
          thinking: { type: 'enabled', budgetTokens: tokens },
        }) satisfies AnthropicProviderOptions,
    );
  }

  if (option.type === 'toggle') {
    const thinking = claude.manual ? manualThinking(model) : ADAPTIVE_THINKING;

    if (claude.always || !thinking) return [];

    return togglePresets(
      { thinking: { type: 'disabled' } } satisfies AnthropicProviderOptions,
      { thinking } satisfies AnthropicProviderOptions,
    );
  }

  const opus45 = claude.family === 'opus' && claude.major === 4 && claude.minor === 5;

  if (claude.manual && !opus45) {
    return anthropicMessages(model, { type: 'budget_tokens', min: 1024 });
  }

  const thinking = opus45 ? manualThinking(model) : ADAPTIVE_THINKING;

  if (!thinking) return [];

  const defaults = claude.major === 4 && claude.minor === 6 ? [...EFFORTS, 'max'] : MAX_EFFORTS;

  return effortPresets({
    values: option.values ?? defaults,
    accepted: MAX_EFFORTS,
    settings: (effort) => ({ thinking, effort }) satisfies AnthropicProviderOptions,
  });
};

const gemini: ReasoningProtocol = (model, option) => {
  if (option.type === 'toggle' && model.id.includes('gemma-')) {
    return togglePresets(
      { thinkingConfig: { thinkingLevel: 'minimal' } } satisfies GoogleLanguageModelOptions,
      {
        thinkingConfig: { includeThoughts: true, thinkingLevel: 'high' },
      } satisfies GoogleLanguageModelOptions,
    );
  }

  if (option.type === 'toggle') {
    return togglePresets(
      {
        thinkingConfig: { includeThoughts: false, thinkingBudget: 0 },
      } satisfies GoogleLanguageModelOptions,
      {
        thinkingConfig: { includeThoughts: true, thinkingBudget: -1 },
      } satisfies GoogleLanguageModelOptions,
    );
  }

  if (option.type === 'budget_tokens') {
    return budgetPresets(
      model,
      option,
      (tokens) =>
        ({
          thinkingConfig: { includeThoughts: true, thinkingBudget: tokens },
        }) satisfies GoogleLanguageModelOptions,
    );
  }

  return effortPresets({
    values: option.values ?? EFFORTS,
    accepted: ['minimal', ...EFFORTS],
    settings: (level) =>
      ({
        thinkingConfig: { includeThoughts: true, thinkingLevel: level },
      }) satisfies GoogleLanguageModelOptions,
  });
};

const bedrockConverse: ReasoningProtocol = (model, option) => {
  const claude = model.id.includes('anthropic');
  const fields = (additionalModelRequestFields: JSONObject) => ({ additionalModelRequestFields });

  if (option.type === 'toggle') {
    if (claude) {
      return togglePresets(
        fields({ thinking: { type: 'disabled' } }),
        fields({ thinking: ADAPTIVE_THINKING }),
      );
    }

    return model.id.includes('amazon.nova-')
      ? togglePresets(
          fields({ reasoningConfig: { type: 'disabled' } }),
          fields({ reasoningConfig: { type: 'enabled' } }),
        )
      : [];
  }

  if (option.type === 'budget_tokens') {
    return budgetPresets(model, option, (tokens) => {
      const reasoningConfig = { type: 'enabled', budgetTokens: tokens } as const;

      return claude
        ? ({ reasoningConfig } satisfies BedrockProviderOptions)
        : fields({ reasoningConfig });
    });
  }

  const thinking = claude && !claudeInfo(model.id).manual ? ADAPTIVE_THINKING : {};
  const gpt = model.id.includes('openai.gpt-') && !model.id.includes('gpt-oss');

  return effortPresets({
    values: option.values ?? EFFORTS,
    accepted: gpt ? ['none', ...MAX_EFFORTS] : MAX_EFFORTS,
    settings: (effort) => {
      if (effort === 'none') return fields({ reasoning: { effort } });

      return {
        reasoningConfig: claude
          ? { ...thinking, maxReasoningEffort: effort }
          : { type: 'enabled', maxReasoningEffort: effort },
      } satisfies BedrockProviderOptions;
    },
  });
};

const cohere: ReasoningProtocol = (model, option) => {
  if (option.type === 'toggle') {
    return togglePresets(
      { thinking: { type: 'disabled' } } satisfies CohereLanguageModelChatOptions,
      { thinking: { type: 'enabled' } } satisfies CohereLanguageModelChatOptions,
    );
  }

  if (option.type === 'budget_tokens') {
    return budgetPresets(
      model,
      option,
      (tokens) =>
        ({
          thinking: { type: 'enabled', tokenBudget: tokens },
        }) satisfies CohereLanguageModelChatOptions,
    );
  }

  return effortPresets({
    values: option.values ?? ['none', 'high'],
    accepted: ['none', ...MAX_EFFORTS],
    settings: (effort) =>
      ({
        thinking: { type: effort === 'none' ? 'disabled' : 'enabled' },
      }) satisfies CohereLanguageModelChatOptions,
  });
};

const deepinfraChat: ReasoningProtocol = (model, option) => {
  if (/kimi[-.]?k2[.-]7-code/i.test(model.id)) return [];

  if (option.type === 'toggle') {
    return togglePresets({ reasoning: { enabled: false } }, { reasoning: { enabled: true } });
  }

  return compatibleChat(model, option);
};

const MISTRAL_NO_EFFORT = new Set(['mistral-large-latest', 'zai-glm-5-3', 'zai-glm-5-3-flash']);

const mistralEffort = openaiChat({
  accepted: ['none', 'high'],
  settings: (effort) => ({ reasoningEffort: effort }) satisfies MistralLanguageModelChatOptions,
});

const mistralChat: ReasoningProtocol = (model, option) => {
  if (MISTRAL_NO_EFFORT.has(model.id)) return [];

  return mistralEffort(model, option);
};

const PROTOCOLS = new Map<string, ReasoningProtocol>([
  ['anthropic', anthropicMessages],
  ['bedrock', bedrockConverse],
  [
    'cerebras',
    openaiChat({
      accepted: ['none', ...EFFORTS],
      settings: (effort) =>
        ({ reasoningEffort: effort }) satisfies CerebrasLanguageModelChatOptions,
    }),
  ],
  ['cohere', cohere],
  ['deepinfra', deepinfraChat],
  [
    'fireworks',
    openaiChat({
      accepted: ['none', ...EFFORTS, 'max'],
      settings: (effort) =>
        ({ reasoningEffort: effort }) satisfies OpenAICompatibleLanguageModelChatOptions,
    }),
  ],
  ['google', gemini],
  [
    'groq',
    openaiChat({
      accepted: ['none', ...EFFORTS],
      settings: (effort) => ({ reasoningEffort: effort }) satisfies GroqLanguageModelChatOptions,
    }),
  ],
  ['mistral', mistralChat],
  ['openai', openaiResponses],
  [
    'perplexity',
    openaiChat({
      accepted: ['minimal', ...EFFORTS, 'xhigh'],
      settings: (effort) => ({ reasoning: { effort } }) satisfies PerplexityLanguageModelOptions,
    }),
  ],
  ['togetherai', compatibleChat],
  [
    'xai',
    openaiChat({
      accepted: ['none', ...EFFORTS, 'xhigh'],
      settings: (effort) =>
        ({ reasoningEffort: effort }) satisfies XaiLanguageModelResponsesOptions,
    }),
  ],
]);

function reasoningTarget(args: ResolveReasoningVariantsArgs) {
  const slash = args.modelId.indexOf('/');

  if (slash <= 0) return undefined;

  const provider = args.modelId.slice(0, slash);
  const id = args.modelId.slice(slash + 1);

  if (args.providerOptionsName) {
    return { id, namespace: args.providerOptionsName, protocol: compatibleChat };
  }

  const sdk = DEFAULT_MODEL_CATALOG.get(args.modelId)?.sdk;

  if (provider === 'bedrock' && sdk?.npm === '@ai-sdk/amazon-bedrock/mantle') {
    return { id, namespace: 'openai', protocol: openaiResponses };
  }

  if (provider === 'vertex') {
    return isVertexAnthropicModel(args.modelId)
      ? { id, namespace: 'anthropic', protocol: anthropicMessages }
      : { id, namespace: 'vertex', protocol: gemini };
  }

  const protocol = PROTOCOLS.get(provider);

  return protocol && { id, namespace: provider, protocol };
}

function rank(key: string): number {
  const index = ORDER.indexOf(key);

  return index === -1 ? ORDER.length : index;
}

function formatTokens(tokens: number): string {
  return tokens < 1000 ? String(tokens) : `${Math.round(tokens / 1000)}k`;
}

function reasoningLabel(preset: ReasoningPreset): string {
  const name = LABELS[preset.key] ?? `${preset.key.charAt(0).toUpperCase()}${preset.key.slice(1)}`;

  return preset.tokens === undefined ? name : `${name} · ${formatTokens(preset.tokens)}`;
}

export function resolveReasoningVariants(args: ResolveReasoningVariantsArgs): ReasoningVariant[] {
  const target = reasoningTarget(args);
  const options = args.options ?? [];

  if (!target || options.length === 0) return [];

  const model = { id: target.id, outputLimit: args.outputLimit };
  const effort = options.find((option) => option.type === 'effort');
  const budget = options.find((option) => option.type === 'budget_tokens');

  const toggle = options.some((option) => option.type === 'toggle')
    ? target.protocol(model, { type: 'toggle' })
    : [];

  const main = effort
    ? target.protocol(model, effort)
    : budget
      ? target.protocol(model, budget)
      : toggle;

  const presets = [...toggle.filter((preset) => preset.key === 'none'), ...main]
    .filter((preset, index, all) => all.findIndex((other) => other.key === preset.key) === index)
    .sort((a, b) => rank(a.key) - rank(b.key));

  return presets.map((preset) => ({
    key: preset.key,
    label: reasoningLabel(preset),
    providerOptions: { [target.namespace]: structuredClone(preset.settings) },
  }));
}

/**
 * Provider options for a run with no reasoning level picked. Claude 5 and later think adaptively by
 * default but omit the thinking text unless asked, so they get the summary requested. Earlier
 * models don't think by default, and asking for the summary would turn thinking on.
 */
export function resolveDefaultReasoning(
  args: ResolveDefaultReasoningArgs,
): SharedV4ProviderOptions | undefined {
  const target = reasoningTarget(args);

  if (!target || !args.options?.length) return undefined;

  const claude = claudeInfo(target.id);

  if (!claude.family || claude.major < 5) return undefined;

  if (target.protocol === anthropicMessages) {
    return { [target.namespace]: { thinking: { ...ADAPTIVE_THINKING } } };
  }

  if (target.protocol === bedrockConverse && target.id.includes('anthropic')) {
    return { [target.namespace]: { reasoningConfig: { ...ADAPTIVE_THINKING } } };
  }

  return undefined;
}

/**
 * Provider options that apply a cross-provider `reasoning_effort` through the model picker's own
 * presets, so chat requests and the picker send the same shape. A model with only an on/off switch
 * gets thinking off for `none` and on for any other known effort. Any other model gets the preset
 * named after the effort, or else the nearest level above it the model offers, or its highest.
 * Unknown efforts get nothing.
 */
export function reasoningForEffort(
  modelId: string,
  effort: string,
): SharedV4ProviderOptions | undefined {
  if (effort === 'thinking' || !ORDER.includes(effort)) return undefined;

  const entry = DEFAULT_MODEL_CATALOG.get(modelId);
  const variants = resolveReasoningVariants({
    modelId,
    options: entry?.capabilities.reasoningOptions,
    outputLimit: entry?.context.output,
  });

  const exact = variants.find((variant) => variant.key === (effort === 'none' ? 'none' : effort));
  if (exact || effort === 'none') return exact?.providerOptions;

  const levels = variants.filter((variant) => variant.key !== 'none');
  const nearest =
    levels.find((variant) => rank(variant.key) >= rank(effort)) ?? levels[levels.length - 1];

  return nearest?.providerOptions;
}
