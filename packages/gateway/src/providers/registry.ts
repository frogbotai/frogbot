import { createAlibaba } from '@ai-sdk/alibaba';
import { createAssemblyAI } from '@ai-sdk/assemblyai';
import { createBaseten } from '@ai-sdk/baseten';
import { createBlackForestLabs } from '@ai-sdk/black-forest-labs';
import { createByteDance } from '@ai-sdk/bytedance';
import { createCerebras } from '@ai-sdk/cerebras';
import { createCohere } from '@ai-sdk/cohere';
import { createDeepgram } from '@ai-sdk/deepgram';
import { createDeepInfra } from '@ai-sdk/deepinfra';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createElevenLabs } from '@ai-sdk/elevenlabs';
import { createFireworks } from '@ai-sdk/fireworks';
import { createGladia } from '@ai-sdk/gladia';
import { createGoogle } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createHuggingFace } from '@ai-sdk/huggingface';
import { createHume } from '@ai-sdk/hume';
import { createLMNT } from '@ai-sdk/lmnt';
import { createLuma } from '@ai-sdk/luma';
import { createMistral } from '@ai-sdk/mistral';
import { createMoonshotAI } from '@ai-sdk/moonshotai';
import { createPerplexity } from '@ai-sdk/perplexity';
import { createProdia } from '@ai-sdk/prodia';
import type {
  EmbeddingModelV3,
  EmbeddingModelV4,
  Experimental_EvaluationModelV4,
  Experimental_VideoModelV4,
  ImageModelV4,
  LanguageModelV3,
  LanguageModelV4,
  RerankingModelV3,
  RerankingModelV4,
  SpeechModelV3,
  SpeechModelV4,
  TranscriptionModelV3,
  TranscriptionModelV4,
} from '@ai-sdk/provider';
import { createTogetherAI } from '@ai-sdk/togetherai';
import { createTypeSafeAi } from '@ai-sdk/typesafe-ai';
import { createVoyage } from '@ai-sdk/voyage';

import {
  ModelIdError,
  ModelNotFoundError,
  ModelUnsupportedOperationError,
  NoProvidersError,
  ProviderNotConfiguredError,
  UnsupportedModalityError,
} from '../errors/gatewayError.js';
import { anthropicProvider } from './anthropic/index.js';
import { resolveAnthropicAwsModelId } from './anthropic-aws/canonical.js';
import { anthropicAwsProvider } from './anthropic-aws/index.js';
import { apiKeyProvider } from './apiKeyProvider.js';
import { azureProvider } from './azure/index.js';
import { resolveBedrockModelId } from './bedrock/canonical.js';
import { bedrockProvider } from './bedrock/index.js';
import {
  bindCallCredential,
  type CallCredential,
  type CallScope,
  withCallCredential,
} from './callCredential.js';
import { type ModelCatalog, type Operation, supportsOperation } from './catalog.js';
import type { TokenCounter } from './countTokens.js';
import { falProvider } from './fal/index.js';
import { klingaiProvider } from './klingai/index.js';
import type { ModelAliases } from './modelAlias.js';
import { openaiProvider } from './openai/index.js';
import {
  buildOpenAICompatibleProvider,
  type OpenAICompatibleConfig,
} from './openai-compatible/index.js';
import { openrouterProvider } from './openrouter/index.js';
import { replicateProvider } from './replicate/index.js';
import { vercelProvider } from './vercel/index.js';
import { vertexProvider } from './vertex/index.js';
import { xaiProvider } from './xai/index.js';

export const providers = {
  alibaba: apiKeyProvider(createAlibaba, 'ALIBABA_API_KEY', 'ALIBABA_BASE_URL'),
  anthropic: anthropicProvider,
  'anthropic-aws': anthropicAwsProvider,
  assemblyai: apiKeyProvider(createAssemblyAI, 'ASSEMBLYAI_API_KEY'),
  bedrock: bedrockProvider,
  azure: azureProvider,
  baseten: apiKeyProvider(createBaseten, 'BASETEN_API_KEY', 'BASETEN_BASE_URL'),
  'black-forest-labs': apiKeyProvider(createBlackForestLabs, 'BFL_API_KEY', 'BFL_BASE_URL'),
  bytedance: apiKeyProvider(createByteDance, 'ARK_API_KEY', 'ARK_BASE_URL'),
  cerebras: apiKeyProvider(createCerebras, 'CEREBRAS_API_KEY', 'CEREBRAS_BASE_URL'),
  cohere: apiKeyProvider(createCohere, 'COHERE_API_KEY', 'COHERE_BASE_URL'),
  deepgram: apiKeyProvider(createDeepgram, 'DEEPGRAM_API_KEY'),
  deepinfra: apiKeyProvider(createDeepInfra, 'DEEPINFRA_API_KEY', 'DEEPINFRA_BASE_URL'),
  deepseek: apiKeyProvider(createDeepSeek, 'DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL'),
  elevenlabs: apiKeyProvider(createElevenLabs, 'ELEVENLABS_API_KEY'),
  fal: falProvider,
  fireworks: apiKeyProvider(createFireworks, 'FIREWORKS_API_KEY', 'FIREWORKS_BASE_URL'),
  gladia: apiKeyProvider(createGladia, 'GLADIA_API_KEY'),
  google: apiKeyProvider(createGoogle, 'GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_BASE_URL'),
  groq: apiKeyProvider(createGroq, 'GROQ_API_KEY', 'GROQ_BASE_URL'),
  hume: apiKeyProvider(createHume, 'HUME_API_KEY'),
  huggingface: apiKeyProvider(createHuggingFace, 'HUGGINGFACE_API_KEY', 'HUGGINGFACE_BASE_URL'),
  klingai: klingaiProvider,
  lmnt: apiKeyProvider(createLMNT, 'LMNT_API_KEY'),
  luma: apiKeyProvider(createLuma, 'LUMA_API_KEY', 'LUMA_BASE_URL'),
  mistral: apiKeyProvider(createMistral, 'MISTRAL_API_KEY', 'MISTRAL_BASE_URL'),
  moonshotai: apiKeyProvider(createMoonshotAI, 'MOONSHOT_API_KEY', 'MOONSHOT_BASE_URL'),
  openai: openaiProvider,
  openrouter: openrouterProvider,
  perplexity: apiKeyProvider(createPerplexity, 'PERPLEXITY_API_KEY', 'PERPLEXITY_BASE_URL'),
  prodia: apiKeyProvider(createProdia, 'PRODIA_TOKEN', 'PRODIA_BASE_URL'),
  replicate: replicateProvider,
  togetherai: apiKeyProvider(createTogetherAI, 'TOGETHER_API_KEY', 'TOGETHER_BASE_URL'),
  'typesafe-ai': apiKeyProvider(createTypeSafeAi, 'TYPESAFE_AI_API_KEY'),
  vercel: vercelProvider,
  vertex: vertexProvider,
  voyage: apiKeyProvider(createVoyage, 'VOYAGE_API_KEY', 'VOYAGE_BASE_URL'),
  xai: xaiProvider,
} as const;

export type ProviderName = keyof typeof providers;

export const PROVIDER_NAMES = Object.keys(providers) as ProviderName[];

export function providerKeyEnvVar(provider: string): string | undefined {
  if (!Object.hasOwn(providers, provider)) return undefined;

  const definition: { envVars: readonly string[]; credentials?: readonly unknown[] } =
    providers[provider as ProviderName];

  return definition.credentials?.length ? definition.envVars[0] : undefined;
}

/**
 * The env-var sets that can each satisfy `provider`'s credential check on their own, for example
 * `[['KLINGAI_API_KEY'], ['KLINGAI_ACCESS_KEY', 'KLINGAI_SECRET_KEY']]`. Empty for providers with
 * no API-key check (bedrock, vertex) and for unknown names.
 */
export function providerCredentialEnvVars(provider: string): string[][] {
  if (!Object.hasOwn(providers, provider)) return [];

  const definition: {
    envVars: readonly string[];
    credentials?: readonly Readonly<Record<string, string | null>>[];
  } = providers[provider as ProviderName];

  return (definition.credentials ?? [])
    .map((form) => Object.values(form))
    .filter((envVars): envVars is string[] => envVars.every((envVar) => envVar !== null));
}

export type GatewayLanguageModel = LanguageModelV4 | LanguageModelV3;

export type GatewayEmbeddingModel = EmbeddingModelV4 | EmbeddingModelV3;

export type GatewaySpeechModel = SpeechModelV4 | SpeechModelV3;

export type GatewayTranscriptionModel = TranscriptionModelV4 | TranscriptionModelV3;

export type GatewayRerankingModel = RerankingModelV4 | RerankingModelV3;

type SettingsOf<K extends ProviderName> = Parameters<(typeof providers)[K]['build']>[0];

type ConfigOf<K extends ProviderName> = SettingsOf<K> & {
  models?: string[];
  credential?: CallCredential<Partial<SettingsOf<K>>>;
};

type InstanceOf<K extends ProviderName> = ReturnType<(typeof providers)[K]['build']>;

/** Union of every provider's AI SDK instance type. Grows automatically with the table. */
export type AIProvider = {
  [K in ProviderName]: InstanceOf<K>;
}[ProviderName] & {
  languageModel: (modelId: string) => GatewayLanguageModel;
  embeddingModel: (modelId: string) => GatewayEmbeddingModel;
  imageModel: (modelId: string) => ImageModelV4;
  videoModel?: (modelId: string) => Experimental_VideoModelV4;
  speechModel?: (modelId: string) => GatewaySpeechModel;
  transcriptionModel?: (modelId: string) => GatewayTranscriptionModel;
  rerankingModel?: (modelId: string) => GatewayRerankingModel;
  evaluationModel?: (modelId: string) => Experimental_EvaluationModelV4;
  /** The provider's own input-token counter for Messages requests, when it has one. */
  countTokens?: TokenCounter;
};

/**
 * Per-provider config map — the loose *runtime* representation used internally
 * (merge, validation, registry build). Known provider keys carry their precise
 * config or a pre-built instance; any other key is a generic OpenAI-compatible
 * endpoint. The public entry points (`createGateway`, `defineConfig`) apply the
 * stricter per-key {@link ProvidersInput} constraint so authoring a config
 * literal gets exact known-key checking that an index signature can't express
 * (see microsoft/TypeScript#17867).
 */
export type ProviderConfigMap = { [K in ProviderName]?: ConfigOf<K> | InstanceOf<K> } & {
  [name: string]: OpenAICompatibleConfig | AIProvider | undefined;
};

/**
 * Authoring constraint for a `providers` object literal. Applied via a generic
 * on the public entry points. For each key the caller actually writes:
 *   - a known provider name → that provider's typed config or a pre-built instance;
 *   - any other key → a generic {@link OpenAICompatibleConfig} (`baseURL` required)
 *     or a pre-built provider instance (duck-typed via {@link ProviderInstanceShape}).
 * This is the per-key branch a string index signature cannot do. The unknown-key
 * branch intentionally uses the minimal instance shape rather than {@link AIProvider}:
 * the full union of built-in instance types can contain an `any`, which would
 * collapse the branch and defeat the `baseURL`-required check.
 */
export type ProvidersInput<C> = {
  [K in keyof C]: K extends ProviderName
    ? ConfigOf<K> | InstanceOf<K>
    : OpenAICompatibleConfig | ProviderInstanceShape;
};

/** Minimal duck-typed provider instance — mirrors {@link isProviderInstance}. */
export type ProviderInstanceShape = {
  languageModel: (modelId: string) => unknown;
};

/** Constructed registry: each key carries that provider's specific instance type. */
export type ProviderRegistry = { [K in ProviderName]?: InstanceOf<K> } & {
  [name: string]: AIProvider | undefined;
};

type ProviderBuilders = {
  [K in ProviderName]: {
    build: (config: Omit<ConfigOf<K>, 'models' | 'credential'>) => InstanceOf<K>;
  };
};

const builders: ProviderBuilders = providers;

function buildOne<K extends ProviderName>(name: K, cfg: ConfigOf<K>): InstanceOf<K> {
  const { models: _, credential, ...providerConfig } = cfg;
  const instance = builders[name].build(providerConfig);

  if (credential) {
    bindCallCredential(instance, {
      credential,
      build: (settings) => builders[name].build({ ...providerConfig, ...settings }),
    });
  }

  return instance;
}

/**
 * Duck-type a value as a pre-built AI SDK provider instance. Every provider
 * instance exposes `languageModel` as a function, and `create*()` factories
 * return callable functions rather than plain objects; shorthand configs are
 * plain option bags with no such method. `embeddingModel` is not required
 * because some adapters (e.g. `@openrouter/ai-sdk-provider`) do not expose it.
 */
export function isProviderInstance(value: unknown): value is AIProvider {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { languageModel?: unknown }).languageModel === 'function'
  );
}

export function buildProviderRegistry(configProviders: ProviderConfigMap): ProviderRegistry {
  const registry: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const knownNames = new Set<string>(PROVIDER_NAMES);

  for (const [name, cfg] of Object.entries(configProviders)) {
    if (cfg === undefined) {
      continue;
    }

    if (isProviderInstance(cfg)) {
      registry[name] = cfg;
    } else if (knownNames.has(name)) {
      registry[name] = buildOne(name as ProviderName, cfg as ConfigOf<ProviderName>);
    } else {
      registry[name] = buildOpenAICompatibleProvider(name, cfg as OpenAICompatibleConfig);
    }
  }

  return registry as ProviderRegistry;
}

const canonicalIdResolvers = new Map<string, (modelId: string) => string>([
  ['bedrock', resolveBedrockModelId],
  ['anthropic-aws', resolveAnthropicAwsModelId],
  ['typesafe-ai', (modelId) => (modelId === 'jev' ? 'jev-latest' : modelId)],
]);

export function canonicalizeModelId(modelId: string): string {
  const slashIndex = modelId.indexOf('/');
  if (slashIndex <= 0 || slashIndex === modelId.length - 1) return modelId;
  const providerName = modelId.slice(0, slashIndex);
  const modelName = modelId.slice(slashIndex + 1);

  return `${providerName}/${canonicalIdResolvers.get(providerName)?.(modelName) ?? modelName}`;
}

export type ProviderModelAllowlists = ReadonlyMap<string, ReadonlySet<string>>;

export type ProviderModelPolicy = {
  /** Client model names mapped to `provider/model` IDs before resolution. */
  aliases?: ModelAliases;
  models?: ModelCatalog;
  allowlists?: ProviderModelAllowlists;
};

export function buildProviderModelAllowlists(config: ProviderConfigMap): ProviderModelAllowlists {
  const allowlists = new Map<string, ReadonlySet<string>>();

  for (const [providerName, entry] of Object.entries(config)) {
    if (!Object.hasOwn(providers, providerName) || !entry || isProviderInstance(entry)) continue;
    const models = (entry as { models?: string[] }).models;
    if (models) {
      allowlists.set(
        providerName,
        new Set(models.map((modelName) => canonicalizeModelId(`${providerName}/${modelName}`))),
      );
    }
  }

  return allowlists;
}

export type ResolveProviderArgs = {
  /** The full canonical model ID (e.g. `openai/gpt-6-sol`). */
  modelId: string;
  /** The operation being requested. */
  operation: Operation;
  /** The constructed provider registry. */
  providers: ProviderRegistry;
  /** Optional model catalog for operation validation. */
  models?: ModelCatalog;
  allowlists?: ProviderModelAllowlists;
  /** The call the provider serves, passed to an entry's `credential`. Default: no context, `'app'`. */
  call?: CallScope;
};

export type ResolvedProvider = {
  /** The provider key (e.g. `openai`). */
  providerName: string;
  /**
   * The model segment after the provider prefix, with friendly aliases
   * resolved to the provider's canonical form (Bedrock, Anthropic on AWS).
   */
  modelName: string;
  /** The AI SDK provider instance. */
  instance: AIProvider;
};

/**
 * Resolve a canonical `<provider>/<model>` ID to a provider instance with
 * operation validation.
 *
 * Throws:
 *   - `NoProvidersError` — registry is completely empty.
 *   - `ModelIdError` — model ID is malformed.
 *   - `ModelNotFoundError` — provider segment is unknown.
 *   - `ProviderNotConfiguredError` — known provider is not in the passed registry.
 *   - `ModelUnsupportedOperationError` — catalog says this model doesn't
 *      support the requested operation.
 */
export function resolveProvider(args: ResolveProviderArgs): ResolvedProvider {
  const { modelId, operation, providers: registry, models, allowlists, call } = args;

  const configuredProviders = Object.keys(registry).filter(
    (k) => registry[k as keyof ProviderRegistry] != null,
  );

  if (configuredProviders.length === 0) {
    throw new NoProvidersError();
  }

  if (typeof modelId !== 'string' || modelId.length === 0) {
    throw new ModelIdError(String(modelId));
  }

  const slashIndex = modelId.indexOf('/');
  if (slashIndex <= 0 || slashIndex === modelId.length - 1) {
    throw new ModelIdError(modelId);
  }

  const providerName = modelId.slice(0, slashIndex);

  const instance = Object.hasOwn(registry, providerName)
    ? registry[providerName as keyof ProviderRegistry]
    : undefined;

  if (!instance) {
    if (Object.hasOwn(providers, providerName)) {
      throw new ProviderNotConfiguredError(providerName);
    }

    throw new ModelNotFoundError(modelId);
  }

  const canonicalModelId = canonicalizeModelId(modelId);
  const allowlist = allowlists?.get(providerName);
  const entry = models?.get(canonicalModelId);
  if (
    (allowlist && !allowlist.has(canonicalModelId)) ||
    (models && !allowlist && Object.hasOwn(providers, providerName) && !entry)
  ) {
    throw new ModelNotFoundError(modelId);
  }

  if (entry && !supportsOperation(entry, operation)) {
    throw new ModelUnsupportedOperationError({ modelId, operation });
  }

  return {
    providerName,
    modelName: canonicalModelId.slice(slashIndex + 1),
    instance: withCallCredential(instance, call ?? { context: {}, via: 'app' }),
  };
}

function unsupported(provider: string, modality: string): never {
  throw new UnsupportedModalityError({ provider, modality, param: 'model' });
}

export function requireVideoModel({
  instance,
  providerName,
  modelName,
}: ResolvedProvider): Experimental_VideoModelV4 {
  return instance.videoModel?.(modelName) ?? unsupported(providerName, 'video');
}

export function requireSpeechModel({
  instance,
  providerName,
  modelName,
}: ResolvedProvider): GatewaySpeechModel {
  return instance.speechModel?.(modelName) ?? unsupported(providerName, 'speech');
}

export function requireTranscriptionModel({
  instance,
  providerName,
  modelName,
}: ResolvedProvider): GatewayTranscriptionModel {
  return instance.transcriptionModel?.(modelName) ?? unsupported(providerName, 'transcription');
}

export function requireRerankingModel({
  instance,
  providerName,
  modelName,
}: ResolvedProvider): GatewayRerankingModel {
  return instance.rerankingModel?.(modelName) ?? unsupported(providerName, 'rerank');
}

export function requireEvaluationModel({
  instance,
  providerName,
  modelName,
}: ResolvedProvider): Experimental_EvaluationModelV4 {
  return instance.evaluationModel?.(modelName) ?? unsupported(providerName, 'evaluate');
}
