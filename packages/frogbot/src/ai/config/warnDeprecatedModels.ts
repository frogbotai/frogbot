import { canonicalizeModelId, DEFAULT_MODEL_CATALOG } from '@frogbotai/gateway';

import type { AgentConfig } from '../../agents/types.js';
import type { AIConfig, CustomProviderEntry, SanitizedAIConfig } from '../types.js';
import { MODELS_DOCS_URL } from './sanitize.js';

const MODEL_KEYS = ['defaultModel', 'smallModel', 'transcriptionModel', 'speechModel'] as const;

function namedModels(
  ai: AIConfig | Omit<SanitizedAIConfig, 'usage'>,
  agents: readonly AgentConfig[],
): string[] {
  const routers = ai.routers ?? {};
  const names: string[] = [];

  for (const [provider, entry] of Object.entries(ai.providers)) {
    if (!entry || entry === true) continue;

    const models =
      (entry as CustomProviderEntry).type === 'openai-compatible'
        ? (entry as CustomProviderEntry).models.map(({ id }) => id)
        : ((entry as { models?: readonly string[] }).models ?? []);

    for (const model of models) names.push(`${provider}/${model}`);
  }

  for (const key of MODEL_KEYS) {
    const model = ai[key];
    if (model !== undefined) names.push(model);
  }

  for (const router of Object.values(routers)) names.push(router.model);

  for (const agent of agents) {
    const { model } = agent;

    if (typeof model === 'string') names.push(model);
    else if (model) {
      if (model.default !== undefined) names.push(model.default);
      if (model.options !== '*') names.push(...model.options);
    }
  }

  return names.map((name) => routers[name]?.model ?? name);
}

function customStatuses(ai: AIConfig | Omit<SanitizedAIConfig, 'usage'>): Map<string, string> {
  const statuses = new Map<string, string>();

  for (const [provider, entry] of Object.entries(ai.providers)) {
    if (!entry || entry === true || (entry as CustomProviderEntry).type !== 'openai-compatible') {
      continue;
    }

    for (const model of (entry as CustomProviderEntry).models) {
      if (model.status) statuses.set(`${provider}/${model.id}`, model.status);
    }
  }

  return statuses;
}

/** Logs one warning naming every deprecated model the config uses. Never throws. */
export function warnDeprecatedModels({
  ai,
  agents = [],
}: {
  ai: AIConfig | Omit<SanitizedAIConfig, 'usage'> | undefined;
  agents?: readonly AgentConfig[];
}): void {
  if (!ai) return;

  const custom = customStatuses(ai);
  const deprecated = new Set(
    namedModels(ai, agents).filter(
      (id) =>
        (custom.get(id) ?? DEFAULT_MODEL_CATALOG.get(canonicalizeModelId(id))?.status) ===
        'deprecated',
    ),
  );

  if (deprecated.size === 0) return;

  // eslint-disable-next-line no-console -- config-time model warnings go to the terminal
  console.warn(
    `[frogbot] These models are marked deprecated by their provider and may stop working: ${[...deprecated].join(', ')}. See ${MODELS_DOCS_URL}.`,
  );
}
