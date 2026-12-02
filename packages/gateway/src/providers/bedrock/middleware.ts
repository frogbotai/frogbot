import type {
  AmazonBedrockEmbeddingModelOptions,
  BedrockProviderOptions,
} from '@ai-sdk/amazon-bedrock';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { calculateReasoningBudgetFromEffort } from '../../utils/params.js';
import { DEFAULT_MODEL_CATALOG } from '../catalog.data.js';
import { claudeAdaptiveEffort, claudeInfo, reasoningForEffort } from '../reasoning.js';
import type { OptionKeys } from '../types.js';

type BedrockReasoningConfig = NonNullable<BedrockProviderOptions['reasoningConfig']>;

/**
 * Injects Bedrock cache point markers into providerOptions when the model
 * supports prompt caching. Bedrock uses explicit `cachePoint` objects rather
 * than Anthropic's `cache_control` field.
 *
 * Only fires for Anthropic models on Bedrock (identified by `anthropic.` prefix).
 */
export const bedrockCachePoint: BeforeUpstreamHook = (args) => {
  const model = args.model;
  if (!model.includes('anthropic.') && !model.includes('claude')) return;

  const processProviderOptions = (providerOptions?: Record<string, Record<string, unknown>>) => {
    if (!providerOptions) return;
    const unknown = providerOptions.unknown;
    const cacheControl = unknown?.cache_control;
    if (!cacheControl || typeof cacheControl !== 'object') return;

    const ttl = (cacheControl as Record<string, unknown>).ttl;

    (providerOptions.bedrock ??= {}).cachePoint = {
      type: 'default',
      ...(ttl === '5m' || ttl === '1h' ? { ttl } : {}),
    };

    delete unknown.cache_control;
    if (Object.keys(unknown).length === 0) delete providerOptions.unknown;
  };

  let lastMessage: Record<string, unknown> | undefined;

  for (const value of args.messages ?? []) {
    if (!value || typeof value !== 'object') continue;
    const message = value as Record<string, unknown>;
    lastMessage = message;

    processProviderOptions(
      message.providerOptions as Record<string, Record<string, unknown>> | undefined,
    );

    if (!Array.isArray(message.content)) continue;

    for (const value of message.content) {
      if (!value || typeof value !== 'object') continue;
      const part = value as Record<string, unknown>;

      processProviderOptions(
        part.providerOptions as Record<string, Record<string, unknown>> | undefined,
      );
    }
  }

  const requestCacheControl = args.providerOptions.unknown?.cache_control;
  if (requestCacheControl && lastMessage) {
    const providerOptions = (lastMessage.providerOptions ??= {}) as Record<
      string,
      Record<string, unknown>
    >;

    providerOptions.unknown = {
      ...(providerOptions.unknown ?? {}),
      cache_control: requestCacheControl,
    };

    processProviderOptions(providerOptions);
    delete args.providerOptions.unknown.cache_control;
    if (Object.keys(args.providerOptions.unknown).length === 0) delete args.providerOptions.unknown;
  }
};

/**
 * Re-homes the neutral `unknown.dimensions` embedding knob into Bedrock's
 * model-family-specific dimension key. Bedrock embedding models differ:
 *   - Nova (`amazon.nova-*embed`): `embeddingDimension`
 *   - Cohere-on-Bedrock (`cohere.embed-*`): `outputDimension`
 *   - Titan (default): `dimensions`
 * (per @ai-sdk/amazon-bedrock amazon-bedrock-embedding-model.ts). Written under
 * the `bedrock` namespace, which the shipped SDK reads (with `amazonBedrock`).
 */
export const bedrockEmbedDimensions: BeforeUpstreamHook = (args) => {
  if (args.operation !== 'embeddings') return;

  const unknown = args.providerOptions.unknown;
  const dimensions = unknown?.dimensions;
  if (typeof dimensions !== 'number') return;

  const modelId = args.model.split('/').pop() ?? '';
  const isNova = modelId.startsWith('amazon.nova-') && modelId.includes('embed');
  const isCohere = modelId.includes('cohere.embed-');

  const options = isNova
    ? ({ embeddingDimension: dimensions } satisfies OptionKeys<AmazonBedrockEmbeddingModelOptions>)
    : isCohere
      ? ({ outputDimension: dimensions } satisfies OptionKeys<AmazonBedrockEmbeddingModelOptions>)
      : ({ dimensions } satisfies OptionKeys<AmazonBedrockEmbeddingModelOptions>);

  args.providerOptions.bedrock = { ...(args.providerOptions.bedrock ?? {}), ...options };

  delete unknown.dimensions;
};

/**
 * Translates the cross-provider `reasoning_effort` param, and the `/v1/messages`
 * `thinking` param re-homed under `anthropic`, into Bedrock's native
 * `reasoningConfig`. Runs before `forwardLanguageParams` drains the `unknown`
 * namespace for Bedrock. Only fires for Claude; explicit `reasoningConfig` wins.
 * Manual-thinking models (Claude 3.7, 4.0–4.5) get a token budget, and ignore the
 * effort when `thinking` is explicit. Every later Claude model gets
 * `maxReasoningEffort`, beside the caller's `thinking` or with adaptive thinking.
 */
export const bedrockThinkingEffort: BeforeUpstreamHook = (args) => {
  if (!args.model.includes('claude') && !args.model.includes('anthropic.')) return;

  const bedrockOpts = args.providerOptions['bedrock'] as { reasoningConfig?: unknown } | undefined;
  const amazonBedrockOpts = args.providerOptions['amazonBedrock'] as
    { reasoningConfig?: unknown } | undefined;

  if (bedrockOpts?.reasoningConfig || amazonBedrockOpts?.reasoningConfig) return;

  const anthropicThinking = (
    args.providerOptions['anthropic'] as
      { thinking?: { type?: unknown; budgetTokens?: unknown; display?: unknown } } | undefined
  )?.thinking;

  const effort = args.providerOptions['unknown']?.['reasoning_effort'];
  const { manual } = claudeInfo(args.model);
  const maxReasoningEffort =
    !manual && typeof effort === 'string' ? claudeAdaptiveEffort(effort) : undefined;

  if (
    anthropicThinking?.type === 'enabled' ||
    anthropicThinking?.type === 'disabled' ||
    anthropicThinking?.type === 'adaptive'
  ) {
    const { budgetTokens, display } = anthropicThinking;

    args.providerOptions['bedrock'] = {
      ...(args.providerOptions['bedrock'] ?? {}),
      ...({
        reasoningConfig: {
          type: anthropicThinking.type,
          ...(typeof budgetTokens === 'number'
            ? ({ budgetTokens } satisfies BedrockReasoningConfig)
            : {}),
          ...(display === 'summarized' || display === 'omitted'
            ? ({ display } satisfies BedrockReasoningConfig)
            : {}),
          ...(maxReasoningEffort ? ({ maxReasoningEffort } satisfies BedrockReasoningConfig) : {}),
        },
      } satisfies BedrockProviderOptions),
    };

    return;
  }

  if (typeof effort !== 'string') return;

  if (!manual) {
    if (!maxReasoningEffort) return;

    args.providerOptions['bedrock'] = {
      ...(args.providerOptions['bedrock'] ?? {}),
      ...({
        reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort },
      } satisfies BedrockProviderOptions),
    };

    return;
  }

  const budgetTokens = calculateReasoningBudgetFromEffort(effort, args.params?.maxOutputTokens);
  if (budgetTokens <= 0) return;

  args.providerOptions['bedrock'] = {
    ...(args.providerOptions['bedrock'] ?? {}),
    ...({ reasoningConfig: { type: 'enabled', budgetTokens } } satisfies BedrockProviderOptions),
  };
};

function catalogId(model: string): string {
  return model.startsWith('bedrock/') ? model : `bedrock/${model}`;
}

function takesConverseEffort(model: string): boolean {
  const entry = DEFAULT_MODEL_CATALOG.get(catalogId(model));

  return (
    entry?.sdk?.npm !== '@ai-sdk/amazon-bedrock/mantle' &&
    (entry?.capabilities.reasoningOptions?.some((option) => option.type === 'effort') ?? false)
  );
}

type Options = Record<string, unknown>;

function record(value: unknown): Options | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Options)
    : undefined;
}

function converseNamespace(providerOptions: Record<string, Options>): 'amazonBedrock' | 'bedrock' {
  return providerOptions['amazonBedrock'] ? 'amazonBedrock' : 'bedrock';
}

function applyPreset(providerOptions: Record<string, Options>, preset: Record<string, Options>) {
  const unknown = providerOptions['unknown'];
  const passthrough = record(unknown?.['additional_model_request_fields']);

  for (const [name, options] of Object.entries(preset)) {
    const namespace = name === 'bedrock' ? converseNamespace(providerOptions) : name;
    const caller = providerOptions[namespace] ?? {};
    const presetFields = record(options['additionalModelRequestFields']);

    const fields = presetFields && {
      ...presetFields,
      ...passthrough,
      ...record(caller['additionalModelRequestFields']),
    };

    providerOptions[namespace] = {
      ...options,
      ...caller,
      ...(fields ? { additionalModelRequestFields: fields } : {}),
    };

    if (fields && passthrough && unknown) delete unknown['additional_model_request_fields'];
  }
}

function hasExplicitReasoningConfig(providerOptions: Record<string, Options>): boolean {
  return Boolean(
    record(providerOptions['bedrock'])?.['reasoningConfig'] ??
    record(providerOptions['amazonBedrock'])?.['reasoningConfig'],
  );
}

/**
 * Translates `reasoning_effort` for non-Claude Bedrock models. Converse models the catalog lists
 * with an effort option get `reasoningConfig.maxReasoningEffort`. Every other catalog reasoning
 * model gets the model picker's preset for the effort: on Converse models with only an on/off
 * switch (DeepSeek, Kimi, Qwen, GLM), `none` turns thinking off and any other effort turns it on;
 * Mantle models get OpenAI's `reasoningEffort`, which their SDK reads under `openai`. Every key
 * the caller set wins, inside `additionalModelRequestFields` too (a passthrough
 * `additional_model_request_fields` included), and Converse settings go to `amazonBedrock` when
 * the caller used it, because the SDK reads only the first of `amazonBedrock` and `bedrock`. Runs after `bedrockThinkingEffort` and consumes the effort on every model,
 * because Converse has no top-level `reasoningEffort`.
 */
export const bedrockReasoningEffort: BeforeUpstreamHook = (args) => {
  const unknown = args.providerOptions['unknown'];
  const effort = unknown?.['reasoning_effort'];
  if (typeof effort !== 'string') return;

  delete unknown['reasoning_effort'];

  if (args.model.includes('claude') || args.model.includes('anthropic.')) return;
  if (hasExplicitReasoningConfig(args.providerOptions)) return;

  const maxReasoningEffort = takesConverseEffort(args.model)
    ? claudeAdaptiveEffort(effort)
    : undefined;

  if (!maxReasoningEffort) {
    const preset = reasoningForEffort(catalogId(args.model), effort);

    if (preset) applyPreset(args.providerOptions, preset);

    return;
  }

  const namespace = converseNamespace(args.providerOptions);

  args.providerOptions[namespace] = {
    ...(args.providerOptions[namespace] ?? {}),
    ...({
      reasoningConfig: { type: 'enabled', maxReasoningEffort },
    } satisfies BedrockProviderOptions),
  };
};

export const bedrockBeforeUpstream: BeforeUpstreamHook[] = [
  bedrockThinkingEffort,
  bedrockReasoningEffort,
  bedrockCachePoint,
  bedrockEmbedDimensions,
];
