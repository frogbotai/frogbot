import { DEFAULT_MODEL_CATALOG } from '../../../packages/gateway/src/providers/catalog.data.js';
import type { ProviderName } from '../../../packages/gateway/src/providers/registry.js';

export type TextWire = 'chat' | 'messages' | 'responses';

export type LiveRoute =
  TextWire | 'cache' | 'embeddings' | 'rerank' | 'transcriptions' | 'speech' | 'images' | 'videos';

export type LiveFeature =
  'tools' | 'vision' | 'pdf' | 'audio' | 'json' | 'reasoning' | 'thinking' | 'cache';

export type SpeechSpec = { model: string; voice: string };

/**
 * A matrix entry's text model. Its features come from the catalog, minus `skip` (feature → reason).
 * A provider with no catalog models sets `uncataloged` (the reason) and hand-lists `features`.
 */
export type LiveTextSpec = {
  model: string;
  skip?: Partial<Record<LiveFeature, string>>;
  uncataloged?: string;
  features?: LiveFeature[];
};

export type LiveProviderEntry = {
  label: string;
  provider?: ProviderName;
  compat?: { baseURL: string; apiKeyEnv: string };
  keys: string[];
  text?: LiveTextSpec;
  /** Extra models that run only the reasoning and thinking scenarios. */
  reasoningModels?: string[];
  embeddings?: string[];
  rerank?: string[];
  transcriptions?: string[];
  speech?: SpeechSpec[];
  images?: string[];
  videos?: string[];
};

function models(label: string, route: string, fallback: string[]): string[] {
  const override = process.env[`E2E_MODEL_${label.toUpperCase()}_${route.toUpperCase()}`];

  if (!override) return fallback;

  return override
    .split(',')
    .map((model) => model.trim())
    .filter((model) => model.length > 0);
}

function text(label: string, model: string, spec: Omit<LiveTextSpec, 'model'> = {}): LiveTextSpec {
  return { ...spec, model: models(label, 'text', [model])[0] };
}

export const LIVE_MATRIX: LiveProviderEntry[] = [
  {
    label: 'openai',
    provider: 'openai',
    keys: ['OPENAI_API_KEY'],
    text: text('openai', 'gpt-6-luna'),
    embeddings: models('openai', 'embeddings', ['text-embedding-3-small']),
    transcriptions: models('openai', 'transcriptions', ['gpt-4o-mini-transcribe']),
    speech: [{ model: 'gpt-4o-mini-tts', voice: 'alloy' }],
    images: models('openai', 'images', ['gpt-image-2.6-flare']),
  },
  {
    label: 'anthropic',
    provider: 'anthropic',
    keys: ['ANTHROPIC_API_KEY'],
    text: text('anthropic', 'claude-sonnet-5'),
    reasoningModels: ['claude-haiku-4-5'],
  },
  {
    label: 'google',
    provider: 'google',
    keys: ['GOOGLE_GENERATIVE_AI_API_KEY'],
    text: text('google', 'gemini-3.8-flash'),
    embeddings: models('google', 'embeddings', ['gemini-embedding-2']),
  },
  {
    label: 'fireworks',
    provider: 'fireworks',
    keys: ['FIREWORKS_API_KEY'],
    text: text('fireworks', 'accounts/fireworks/models/deepseek-v4p1-flash'),
  },
  {
    label: 'groq',
    provider: 'groq',
    keys: ['GROQ_API_KEY'],
    text: text('groq', 'openai/gpt-oss-120b'),
    transcriptions: models('groq', 'transcriptions', ['whisper-large-v3-turbo']),
  },
  {
    label: 'mistral',
    provider: 'mistral',
    keys: ['MISTRAL_API_KEY'],
    text: text('mistral', 'mistral-small-latest'),
    embeddings: models('mistral', 'embeddings', ['mistral-embed']),
  },
  {
    label: 'deepseek',
    provider: 'deepseek',
    keys: ['DEEPSEEK_API_KEY'],
    text: text('deepseek', 'deepseek-chat', {
      uncataloged: 'the catalog has no deepseek models',
      features: ['tools', 'json', 'cache'],
    }),
  },
  {
    label: 'cohere',
    provider: 'cohere',
    keys: ['COHERE_API_KEY'],
    text: text('cohere', 'command-a-plus-05-2026'),
    embeddings: models('cohere', 'embeddings', ['embed-v4.0']),
    rerank: models('cohere', 'rerank', ['rerank-v3.5']),
  },
  {
    label: 'bedrock',
    provider: 'bedrock',
    keys: ['AWS_BEARER_TOKEN_BEDROCK'],
    text: text('bedrock', 'us.anthropic.claude-haiku-5-5'),
    reasoningModels: ['global.anthropic.claude-haiku-4-5-20251001-v1:0'],
  },
  {
    label: 'voyage',
    provider: 'voyage',
    keys: ['VOYAGE_API_KEY'],
    embeddings: models('voyage', 'embeddings', ['voyage-3']),
    rerank: models('voyage', 'rerank', ['rerank-2.5']),
  },
  {
    label: 'vertex',
    provider: 'vertex',
    keys: ['GOOGLE_VERTEX_PROJECT', 'GOOGLE_APPLICATION_CREDENTIALS'],
    text: text('vertex', 'gemini-3.8-flash'),
  },
  {
    label: 'azure',
    provider: 'azure',
    keys: ['AZURE_API_KEY', 'AZURE_RESOURCE_NAME'],
    text: text('azure', 'gpt-4o-mini', {
      uncataloged: 'the catalog has no azure models; deployments are per resource',
      features: ['tools', 'vision', 'json'],
    }),
  },
  {
    label: 'replicate',
    provider: 'replicate',
    keys: ['REPLICATE_API_TOKEN'],
    images: models('replicate', 'images', ['black-forest-labs/flux-schnell']),
  },
  {
    label: 'fal',
    provider: 'fal',
    keys: ['FAL_API_KEY'],
    images: models('fal', 'images', ['fal-ai/flux/schnell']),
  },
  {
    label: 'elevenlabs',
    provider: 'elevenlabs',
    keys: ['ELEVENLABS_API_KEY'],
    speech: [{ model: 'eleven_flash_v2_5', voice: 'JBFqnCBsd6RMkjVDRZzb' }],
  },
  {
    label: 'deepgram',
    provider: 'deepgram',
    keys: ['DEEPGRAM_API_KEY'],
    transcriptions: models('deepgram', 'transcriptions', ['nova-3']),
  },
  {
    label: 'openrouter',
    provider: 'openrouter',
    keys: ['OPENROUTER_API_KEY'],
    text: text('openrouter', 'anthropic/claude-sonnet-5'),
  },
];

/** Chat providers with catalog models that have no matrix entry, and why. */
export const LIVE_EXCLUDED: Record<string, string> = {
  cerebras: 'no live key; the open-weight models it serves already run on groq and fireworks',
  deepinfra: 'no live key; the open-weight models it serves already run on groq and fireworks',
  togetherai: 'no live key; the open-weight models it serves already run on groq and fireworks',
  vercel: 'a router; openrouter covers the routed path',
  xai: 'not in the matrix yet, though XAI_API_KEY is in .env.live.example',
};

const CLAUDE = /claude/i;

/** The catalog id of `model` on `entry`'s provider, for example `bedrock/us.anthropic.claude-haiku-5-5`. */
export function catalogId(entry: LiveProviderEntry, model: string): string {
  return `${entry.provider ?? entry.label}/${model}`;
}

/** Whether the catalog has any model on `provider`. */
export function providerCataloged(provider: string): boolean {
  for (const id of DEFAULT_MODEL_CATALOG.keys()) {
    if (id.startsWith(`${provider}/`)) return true;
  }

  return false;
}

/** The features the catalog gives `id`, before any `skip`. Throws when `id` isn't in the catalog. */
export function catalogFeatures(id: string): LiveFeature[] {
  const model = DEFAULT_MODEL_CATALOG.get(id);

  if (!model) throw new Error(`live matrix model ${id} is not in the model catalog`);

  const { capabilities, modalities } = model;
  const flags: Record<LiveFeature, boolean> = {
    tools: capabilities.toolCalling === true,
    json: capabilities.structuredOutput === true,
    reasoning: capabilities.reasoning === true,
    thinking: capabilities.reasoning === true && CLAUDE.test(id),
    vision: modalities.input.includes('image'),
    pdf: modalities.input.includes('pdf'),
    audio: modalities.input.includes('audio'),
    cache: capabilities.promptCaching === true,
  };

  return (Object.keys(flags) as LiveFeature[]).filter((feature) => flags[feature]);
}

/** The features `entry`'s text model runs: the catalog's minus `skip`, or the hand list when uncataloged. */
export function liveFeatures(entry: LiveProviderEntry): Set<LiveFeature> {
  const spec = entry.text;

  if (!spec) return new Set();

  const features = spec.uncataloged
    ? (spec.features ?? [])
    : catalogFeatures(catalogId(entry, spec.model));

  return new Set(features.filter((feature) => !spec.skip?.[feature]));
}

const SWEEP_LEFT_OUT = new Set(['openrouter', 'vercel']);
const BEDROCK_REGIONS = new Set(['apac', 'au', 'ca', 'eu', 'global', 'in', 'jp', 'us-gov']);

export type SweepModel = { model: string; catalogModel: string; features: Set<LiveFeature> };

function sweepable(provider: string, model: string): boolean {
  return provider !== 'bedrock' || !BEDROCK_REGIONS.has(model.split('.')[0]);
}

/** Every catalog model with reasoning options on the selected providers, for `E2E_SWEEP=1`. */
export function sweepModels(): Array<{ entry: LiveProviderEntry; models: SweepModel[] }> {
  return selectedEntries().flatMap((entry) => {
    const provider = entry.provider;

    if (!provider || SWEEP_LEFT_OUT.has(provider)) return [];

    const models = [...DEFAULT_MODEL_CATALOG.values()]
      .filter((model) => model.id.startsWith(`${provider}/`))
      .filter((model) => (model.capabilities.reasoningOptions?.length ?? 0) > 0)
      .map((model) => model.id.slice(provider.length + 1))
      .filter((model) => sweepable(provider, model))
      .map((model) => ({
        model: `${entry.label}/${model}`,
        catalogModel: catalogId(entry, model),
        features: new Set(catalogFeatures(catalogId(entry, model))),
      }));

    return models.length > 0 ? [{ entry, models }] : [];
  });
}

function csvFilter(envVar: string): Set<string> | undefined {
  const raw = process.env[envVar];

  if (!raw) return undefined;

  return new Set(
    raw
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function selectedEntries(): LiveProviderEntry[] {
  const providers = csvFilter('E2E_PROVIDERS');

  return LIVE_MATRIX.filter((entry) => !providers || providers.has(entry.label));
}

export function routeEnabled(route: LiveRoute): boolean {
  const routes = csvFilter('E2E_ROUTES');

  return !routes || routes.has(route);
}
