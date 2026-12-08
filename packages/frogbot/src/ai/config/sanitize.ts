import type { IconName } from '../../admin/icons.js';
import { iconNames } from '../../admin/icons.js';
import type { ValidationMode } from '../../config/validationContext.js';
import type { PieceInstance } from '../../pieces/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { isRecord } from '../../utilities/isRecord.js';
import { isKnownModelId } from '../catalog.js';
import { builtInKeyError } from '../credentials.js';
import {
  getConfiguredChatModelIds,
  getConfiguredModelIds,
  getConfiguredSpeechModelIds,
  getConfiguredTranscriptionModelIds,
} from '../models.js';
import { isProviderName } from '../providerNames.js';
import type {
  AIChatConfig,
  AIChatMode,
  AIConfig,
  RouterConfig,
  SanitizedAICompactionConfig,
  SanitizedAIConfig,
} from '../types.js';

export const defaultAccessFn = ({ req }: { req: FrogBotRequest }) => !!req.user;

const VERTEX_KEYS = new Set(['project', 'location', 'googleAuthOptions', 'anthropic', 'models']);

function usesFileModality(modalities: unknown): boolean {
  if (!isRecord(modalities)) return false;

  return [modalities.input, modalities.output].some(
    (list) => Array.isArray(list) && list.includes('file'),
  );
}

export type SanitizedAIBase = Omit<SanitizedAIConfig, 'usage'>;

const DEFAULT_COMPACTION_KEEP = 15_000;

function sanitizeCompaction(compaction: unknown): SanitizedAICompactionConfig {
  if (compaction === undefined) return { auto: true, keep: DEFAULT_COMPACTION_KEEP };

  if (!isRecord(compaction)) throw new Error('[frogbot] `ai.compaction` must be an object.');

  if (compaction.auto !== undefined && typeof compaction.auto !== 'boolean') {
    throw new Error('[frogbot] `ai.compaction.auto` must be a boolean.');
  }

  for (const key of ['buffer', 'keep'] as const) {
    const value = compaction[key];

    if (value !== undefined && !(Number.isInteger(value) && (value as number) >= 0)) {
      throw new Error(`[frogbot] \`ai.compaction.${key}\` must be a non-negative integer.`);
    }
  }

  return {
    auto: compaction.auto !== false,
    ...(compaction.buffer === undefined ? {} : { buffer: compaction.buffer as number }),
    keep: (compaction.keep as number | undefined) ?? DEFAULT_COMPACTION_KEEP,
  };
}

function sanitizeChat(chat: unknown): AIChatConfig {
  if (!isRecord(chat)) throw new Error('[frogbot] `ai.chat` must be an object.');

  if (
    chat.defaultAgent !== undefined &&
    (typeof chat.defaultAgent !== 'string' || !chat.defaultAgent.trim())
  ) {
    throw new Error('[frogbot] `ai.chat.defaultAgent` must be a non-empty agent slug.');
  }

  if (chat.pickers !== undefined && typeof chat.pickers !== 'boolean') {
    throw new Error('[frogbot] `ai.chat.pickers` must be a boolean.');
  }

  if (chat.asks !== undefined) {
    if (!isRecord(chat.asks)) throw new Error('[frogbot] `ai.chat.asks` must be an object.');

    for (const key of ['depth', 'parallel'] as const) {
      const value = chat.asks[key];

      if (value !== undefined && (!Number.isInteger(value) || (value as number) < 1)) {
        throw new Error(`[frogbot] \`ai.chat.asks.${key}\` must be a whole number of at least 1.`);
      }
    }
  }

  return {
    ...(chat.defaultAgent === undefined ? {} : { defaultAgent: chat.defaultAgent }),
    ...(chat.pickers === undefined ? {} : { pickers: chat.pickers }),
    ...(chat.asks === undefined ? {} : { asks: chat.asks }),
    ...(chat.modes === undefined ? {} : { modes: sanitizeModes(chat.modes) }),
  };
}

function sanitizeModes(modes: unknown): AIChatMode[] {
  if (!Array.isArray(modes) || modes.length === 0) {
    throw new Error('[frogbot] `ai.chat.modes` must be a non-empty array.');
  }

  const values = new Set<string>();

  return modes.map((mode: unknown, index) => {
    const label = `\`ai.chat.modes[${index}]\``;

    if (
      !isRecord(mode) ||
      typeof mode.value !== 'string' ||
      !mode.value.trim() ||
      typeof mode.label !== 'string' ||
      !mode.label.trim()
    ) {
      throw new Error(`[frogbot] ${label} must have a non-empty \`value\` and \`label\`.`);
    }

    if (values.has(mode.value)) {
      throw new Error(`[frogbot] ${label} repeats the value '${mode.value}'.`);
    }

    values.add(mode.value);

    if (mode.icon !== undefined && !iconNames.includes(mode.icon as IconName)) {
      throw new Error(`[frogbot] ${label} has an unknown icon '${String(mode.icon)}'.`);
    }

    return {
      value: mode.value,
      label: mode.label,
      ...(mode.icon === undefined ? {} : { icon: mode.icon as IconName }),
    };
  });
}

/** `ai` with every linked provider configured; listing the piece in `connections` chooses it. */
export function linkAIProviders(
  ai: AIConfig | undefined,
  linked: Readonly<Record<string, PieceInstance>>,
): AIConfig {
  const providers: AIConfig['providers'] = { ...ai?.providers };

  for (const name of Object.keys(linked)) providers[name] ??= true;

  return { ...ai, providers };
}

export function sanitizeAI(
  ai: AIConfig,
  mode: ValidationMode,
  linked: Readonly<Record<string, PieceInstance>> = {},
): SanitizedAIBase {
  if (!isRecord(ai.providers)) {
    throw new Error('[frogbot] `ai.providers` is required and must be an object.');
  }

  const configured = Object.values(ai.providers).filter((entry) => entry != null);
  if (configured.length === 0) {
    throw new Error('[frogbot] At least one AI provider must be configured under `ai.providers`.');
  }

  for (const [key, entry] of Object.entries(ai.providers)) {
    if (entry === undefined) {
      continue;
    }

    if (!key.trim()) {
      throw new Error('[frogbot] AI provider names must not be empty.');
    }

    if (entry === true) {
      if (!isProviderName(key)) {
        throw new Error(`[frogbot] Custom provider '${key}' must have type: 'openai-compatible'.`);
      }

      continue;
    }

    if (!isRecord(entry)) {
      throw new Error(`[frogbot] Provider '${key}' must be true or an object.`);
    }

    const provider: Record<string, unknown> = entry;
    if ('type' in provider || 'baseUrl' in provider) {
      const custom = provider;
      if (custom.type !== 'openai-compatible') {
        throw new Error(`[frogbot] Custom provider '${key}' must have type: 'openai-compatible'.`);
      }

      if (typeof custom.baseUrl !== 'string' || !custom.baseUrl.trim()) {
        throw new Error(`[frogbot] Custom provider '${key}' requires a baseUrl.`);
      }

      if (!custom.models || !Array.isArray(custom.models) || custom.models.length === 0) {
        throw new Error(`[frogbot] Custom provider '${key}' requires a non-empty models array.`);
      }

      for (const model of custom.models) {
        if (!isRecord(model) || typeof model.id !== 'string' || !model.id.trim() || !model.mode) {
          throw new Error(
            `[frogbot] Every model for custom provider '${key}' requires an id and mode.`,
          );
        }

        if (usesFileModality(model.modalities)) {
          throw new Error(
            `[frogbot] Model '${model.id}' for custom provider '${key}' uses the type 'file'. Rename it to 'pdf'.`,
          );
        }
      }

      continue;
    }

    if (!isProviderName(key)) {
      throw new Error(`[frogbot] Custom provider '${key}' must have type: 'openai-compatible'.`);
    }

    if (provider.models !== undefined) {
      if (!Array.isArray(provider.models)) {
        throw new Error(`[frogbot] Provider '${key}' models must be an array.`);
      }

      for (const model of provider.models) {
        if (typeof model !== 'string' || !isKnownModelId(`${key}/${model}`, new Set([key]))) {
          throw new Error(
            `[frogbot] Provider '${key}' models contains unknown model: ${String(model)}.`,
          );
        }
      }
    }

    if (key === 'bedrock') {
      const hasRegion = typeof provider.region === 'string' && !!provider.region.trim();
      const hasAccessKey =
        typeof provider.accessKeyId === 'string' && !!provider.accessKeyId.trim();

      const hasSecretKey =
        typeof provider.secretAccessKey === 'string' && !!provider.secretAccessKey.trim();

      const hasCredentialProvider = typeof provider.credentialProvider === 'function';
      if (!hasRegion && !hasAccessKey && !hasSecretKey && !hasCredentialProvider) {
        throw new Error(
          `[frogbot] Provider 'bedrock' requires a region or explicit AWS credentials.`,
        );
      }

      if (hasAccessKey !== hasSecretKey) {
        throw new Error(
          `[frogbot] Provider 'bedrock' requires both accessKeyId and secretAccessKey when either is set.`,
        );
      }

      if (hasCredentialProvider && (hasAccessKey || hasSecretKey)) {
        throw new Error(
          `[frogbot] Provider 'bedrock' accepts either accessKeyId and secretAccessKey or a credentialProvider, not both.`,
        );
      }

      continue;
    }

    if (key === 'vertex') {
      const unknownKey = Object.keys(provider).find((name) => !VERTEX_KEYS.has(name));
      if (unknownKey !== undefined) {
        throw new Error(`[frogbot] Provider 'vertex' does not accept '${unknownKey}'.`);
      }

      for (const name of ['project', 'location'] as const) {
        const value = provider[name];
        if (typeof value !== 'string' || !value.trim()) {
          throw new Error(`[frogbot] Provider 'vertex' requires a non-empty ${name}.`);
        }
      }

      if (provider.anthropic !== undefined) {
        const location = isRecord(provider.anthropic) ? provider.anthropic.location : undefined;
        if (typeof location !== 'string' || !location.trim()) {
          throw new Error(`[frogbot] Provider 'vertex' requires a non-empty anthropic.location.`);
        }
      }

      continue;
    }

    const keyError = builtInKeyError(key, provider.apiKey);
    if (keyError) throw new Error(keyError);
  }

  if (ai.routers !== undefined && !isRecord(ai.routers)) {
    throw new Error('[frogbot] `ai.routers` must be an object.');
  }

  const routers: Record<string, RouterConfig> = ai.routers ?? {};

  for (const [slug, router] of Object.entries(routers)) {
    if (!isRecord(router) || typeof router.model !== 'string' || !router.model.trim()) {
      throw new Error(`[frogbot] Router '${slug}' requires a model.`);
    }
  }

  const providers = new Set(
    Object.entries(ai.providers)
      .filter(([, entry]) => entry != null)
      .map(([name]) => name),
  );

  if (ai.defaultModel !== undefined) {
    const model = routers[ai.defaultModel]?.model ?? ai.defaultModel;
    const separator = model.indexOf('/');
    const provider = separator > 0 ? model.slice(0, separator) : '';

    if (!provider || !providers.has(provider)) {
      throw new Error(
        `[frogbot] defaultModel '${ai.defaultModel}' does not resolve to a configured provider or router.`,
      );
    }
  }

  const configuredModelIds = new Set(getConfiguredModelIds(ai));
  const modelChecks = [
    ['smallModel', new Set(getConfiguredChatModelIds(ai)), 'a chat model'],
    [
      'transcriptionModel',
      new Set(getConfiguredTranscriptionModelIds(ai)),
      'a transcription model',
    ],
    ['speechModel', new Set(getConfiguredSpeechModelIds(ai)), 'a speech model'],
  ] as const;

  for (const [key, modeModelIds, kind] of modelChecks) {
    const model = ai[key];

    if (model === undefined) continue;

    const target = routers[model]?.model;
    const message =
      !configuredModelIds.has(model) || (target !== undefined && !configuredModelIds.has(target))
        ? `[frogbot] ai.${key} '${model}' is not configured.`
        : !modeModelIds.has(model)
          ? `[frogbot] ai.${key} '${model}' is not ${kind}.`
          : undefined;

    if (!message) continue;

    if (mode === 'runtime') throw new Error(message);

    // eslint-disable-next-line no-console -- build-time config warnings go to the terminal
    console.warn(message);
  }

  const hooks = {
    beforeOperation: ai.hooks?.beforeOperation ?? [],
    beforeUpstream: ai.hooks?.beforeUpstream ?? [],
    afterUpstream: ai.hooks?.afterUpstream ?? [],
    afterError: ai.hooks?.afterError ?? [],
    afterOperation: ai.hooks?.afterOperation ?? [],
  };

  const access = {
    generate: ai.access?.generate ?? defaultAccessFn,
    embed: ai.access?.embed ?? defaultAccessFn,
    transcribe: ai.access?.transcribe ?? defaultAccessFn,
    rerank: ai.access?.rerank ?? defaultAccessFn,
    evaluate: ai.access?.evaluate ?? defaultAccessFn,
  };

  const _internal = {
    deploymentId: ai.deploymentId ?? process.env.FROGBOT_DEPLOYMENT_ID ?? 'local',
  };

  const telemetry = {
    enabled: ai.telemetry?.enabled !== false,
    enrichSpan: ai.telemetry?.enrichSpan,
  };

  return {
    providers: ai.providers,
    ...(Object.keys(linked).length > 0 && { linkedProviders: linked }),
    routers,
    defaultModel: ai.defaultModel,
    smallModel: ai.smallModel,
    compaction: sanitizeCompaction(ai.compaction),
    transcriptionModel: ai.transcriptionModel,
    speechModel: ai.speechModel,
    speechVoice: ai.speechVoice,
    hooks,
    access,
    telemetry,
    ...(ai.chat === undefined ? {} : { chat: sanitizeChat(ai.chat) }),
    _internal,
  };
}
