import type {
  AmazonBedrockEmbeddingModelOptions,
  BedrockProviderOptions,
} from '@ai-sdk/amazon-bedrock';

import type { BeforeUpstreamHook, BeforeUpstreamHookArgs } from '../../hooks.js';
import { calculateReasoningBudgetFromEffort } from '../../utils/params.js';
import { DEFAULT_MODEL_CATALOG } from '../catalog.data.js';
import type { ModelContext } from '../catalog.js';
import { claudeAdaptiveEffort, claudeInfo, reasoningForEffort } from '../reasoning.js';
import type { OptionKeys } from '../types.js';
import { bedrockOutputLimit, estimatePromptTokens } from './outputLimit.js';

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

function converseNamespace(providerOptions: Record<string, unknown>): 'amazonBedrock' | 'bedrock' {
  return providerOptions['amazonBedrock'] ? 'amazonBedrock' : 'bedrock';
}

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

  const namespace = converseNamespace(args.providerOptions);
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

    args.providerOptions[namespace] = {
      ...(args.providerOptions[namespace] ?? {}),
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

    args.providerOptions[namespace] = {
      ...(args.providerOptions[namespace] ?? {}),
      ...({
        reasoningConfig: { type: 'adaptive', display: 'summarized', maxReasoningEffort },
      } satisfies BedrockProviderOptions),
    };

    return;
  }

  const budgetTokens = calculateReasoningBudgetFromEffort(effort, args.params?.maxOutputTokens);
  if (budgetTokens <= 0) return;

  args.providerOptions[namespace] = {
    ...(args.providerOptions[namespace] ?? {}),
    ...({ reasoningConfig: { type: 'enabled', budgetTokens } } satisfies BedrockProviderOptions),
  };
};

const REGION_PREFIX = /^(?:us|eu|jp|apac|au|ca|global|in|us-gov)\./;
const REGIONS = ['us', 'eu', 'global', 'jp', 'apac'];

function catalogId(model: string): string {
  const id = model.startsWith('bedrock/') ? model : `bedrock/${model}`;
  const base = id.slice('bedrock/'.length).replace(REGION_PREFIX, '');

  return (
    [id, `bedrock/${base}`, ...REGIONS.map((region) => `bedrock/${region}.${base}`)].find(
      (candidate) => DEFAULT_MODEL_CATALOG.get(candidate)?.capabilities.reasoningOptions?.length,
    ) ?? id
  );
}

type Options = Record<string, unknown>;

function record(value: unknown): Options | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Options)
    : undefined;
}

const PASSTHROUGH_FIELDS = ['additional_model_request_fields', 'additionalModelRequestFields'];

function callerFields(providerOptions: Record<string, Options>, namespace: string): Options {
  const unknown = providerOptions['unknown'];

  return Object.assign(
    {},
    ...PASSTHROUGH_FIELDS.map((key) => record(unknown?.[key])),
    record(providerOptions[namespace]?.['additionalModelRequestFields']),
  ) as Options;
}

function hasExplicitReasoning(providerOptions: Record<string, Options>, fields: Options): boolean {
  return Boolean(
    providerOptions['unknown']?.['reasoning_config'] ??
    providerOptions['unknown']?.['reasoningConfig'] ??
    record(providerOptions['bedrock'])?.['reasoningConfig'] ??
    record(providerOptions['amazonBedrock'])?.['reasoningConfig'] ??
    fields['reasoningConfig'] ??
    fields['reasoning_effort'] ??
    record(fields['reasoning'])?.['effort'],
  );
}

function mergeFields(preset: Options, caller: Options): Options {
  const merged: Options = { ...preset, ...caller };

  for (const [key, value] of Object.entries(preset)) {
    const callerValue = record(caller[key]);

    if (record(value) && callerValue) merged[key] = { ...record(value), ...callerValue };
  }

  return merged;
}

function applyPreset(providerOptions: Record<string, Options>, preset: Record<string, Options>) {
  const unknown = providerOptions['unknown'];

  for (const [name, options] of Object.entries(preset)) {
    const namespace = name === 'bedrock' ? converseNamespace(providerOptions) : name;
    const caller = providerOptions[namespace] ?? {};
    const fields = callerFields(providerOptions, namespace);
    const presetFields =
      record(options['additionalModelRequestFields']) ?? (name === 'bedrock' ? {} : undefined);

    const merged = presetFields && mergeFields(presetFields, fields);

    providerOptions[namespace] = {
      ...options,
      ...caller,
      ...(merged && Object.keys(merged).length > 0 ? { additionalModelRequestFields: merged } : {}),
    };

    if (merged && unknown) for (const key of PASSTHROUGH_FIELDS) delete unknown[key];
  }
}

/**
 * Translates `reasoning_effort` for non-Claude Bedrock models into the model picker's preset for
 * that effort, so chat requests and the picker send the same shape. Converse effort models (GPT,
 * Nova) get `reasoningConfig.maxReasoningEffort`, and Nova `high` drops `temperature`, `topP` and
 * `topK`, which Nova rejects with it. Converse models with only an on/off switch (DeepSeek, Kimi,
 * Qwen, GLM) get nothing until their request shape is confirmed. Mantle models get OpenAI's
 * `reasoningEffort` under `openai`, which their SDK reads. An effort the model doesn't list maps
 * to its nearest level above.
 *
 * The caller's own reasoning settings win: a `reasoningConfig`, or a `reasoningConfig` or
 * `reasoning.effort` in `additionalModelRequestFields` (passthrough included) leaves the request
 * alone. Other caller keys win key by key. Converse settings go to `amazonBedrock` when the caller
 * used it, because the SDK reads only the first of `amazonBedrock` and `bedrock`. Runs after
 * `bedrockThinkingEffort` and consumes the effort on every model, because Converse has no
 * top-level `reasoningEffort`.
 */
export const bedrockReasoningEffort: BeforeUpstreamHook = (args) => {
  const unknown = args.providerOptions['unknown'];
  const effort = unknown?.['reasoning_effort'];
  if (typeof effort !== 'string') return;

  delete unknown['reasoning_effort'];

  if (args.model.includes('claude') || args.model.includes('anthropic.')) return;

  const fields = callerFields(args.providerOptions, converseNamespace(args.providerOptions));
  if (hasExplicitReasoning(args.providerOptions, fields)) return;

  const preset = reasoningForEffort(catalogId(args.model), effort);
  if (!preset) return;

  applyPreset(args.providerOptions, preset);

  const reasoningConfig = record(record(preset['bedrock'])?.['reasoningConfig']);

  if (reasoningConfig?.['maxReasoningEffort'] === 'high' && args.params) {
    Object.assign(args.params, { temperature: undefined, topP: undefined, topK: undefined });
  }
};

function catalogContext(model: string): ModelContext | undefined {
  const id = model.startsWith('bedrock/') ? model : `bedrock/${model}`;
  const base = id.slice('bedrock/'.length).replace(REGION_PREFIX, '');

  for (const candidate of [id, `bedrock/${base}`, ...REGIONS.map((r) => `bedrock/${r}.${base}`)]) {
    const context = DEFAULT_MODEL_CATALOG.get(candidate)?.context;
    if (context && context.output > 0) return context;
  }

  return undefined;
}

function thinkingBudget(providerOptions: Record<string, Options>): number {
  const config = record(providerOptions[converseNamespace(providerOptions)]?.['reasoningConfig']);
  const budget = config?.['type'] === 'enabled' ? config['budgetTokens'] : undefined;

  return typeof budget === 'number' ? budget : 0;
}

function sdkAddsBudget(args: BeforeUpstreamHookArgs): boolean {
  const reasoning = args.params?.reasoning;
  if (reasoning === undefined || reasoning === 'provider-default' || reasoning === 'none') {
    return false;
  }

  if (!args.model.includes('claude') && !args.model.includes('anthropic.')) return false;

  const options = args.providerOptions[converseNamespace(args.providerOptions)];

  return claudeInfo(args.model).manual && !record(options)?.['reasoningConfig'];
}

/**
 * Sends the model's own output limit when the caller sets none, because Bedrock otherwise stops
 * at 4,096 tokens. The limit is fitted to the room the prompt leaves in the context window, and
 * leaves room for a thinking budget, which Bedrock adds on top. A set `maxOutputTokens` and a
 * model the catalog has no limit for are left alone. Runs after every `beforeUpstream` hook and
 * after passthrough params are forwarded, so it sees every thinking budget the request will send.
 */
export const bedrockOutputLimitDefault: BeforeUpstreamHook = (args) => {
  if (!args.params || args.params.maxOutputTokens != null) return;
  if (sdkAddsBudget(args)) return;

  const context = catalogContext(args.model);
  if (!context) return;

  const limit = bedrockOutputLimit({
    context,
    promptTokens: estimatePromptTokens({ messages: args.messages, tools: args.tools }),
    thinkingBudget: thinkingBudget(args.providerOptions),
  });

  if (limit !== undefined) args.params.maxOutputTokens = limit;
};

export const bedrockBeforeUpstream: BeforeUpstreamHook[] = [
  bedrockThinkingEffort,
  bedrockReasoningEffort,
  bedrockCachePoint,
  bedrockEmbedDimensions,
];
