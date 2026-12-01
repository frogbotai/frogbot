import type { SanitizedAgentConfig } from '../agents/types.js';
import { isDeprecatedModel, replacementForModel } from './catalog.js';
import type { SanitizedAIConfig } from './types.js';

const DOCS = 'https://docs.frogbot.ai/ai/overview#deprecated-models';

/** A config value that names a model its provider deprecated. */
export type DeprecatedModelUse = { path: string; model: string; replacement?: string };

/** Every config value that names a deprecated model, with the model to switch to. */
export function findDeprecatedModels({
  ai,
  agents,
}: {
  ai?: SanitizedAIConfig;
  agents?: readonly SanitizedAgentConfig[];
}): DeprecatedModelUse[] {
  const uses: DeprecatedModelUse[] = [];

  const add = (path: string, model: unknown) => {
    if (typeof model !== 'string' || !isDeprecatedModel(model)) return;

    const replacement = replacementForModel(model);

    uses.push({ path, model, ...(replacement ? { replacement } : {}) });
  };

  if (ai) {
    for (const key of [
      'defaultModel',
      'smallModel',
      'transcriptionModel',
      'speechModel',
    ] as const) {
      add(`ai.${key}`, ai[key]);
    }

    for (const [slug, router] of Object.entries(ai.routers)) {
      add(`ai.routers.${slug}.model`, router.model);
    }
  }

  for (const agent of agents ?? []) {
    add(`agents.${agent.slug}.model.default`, agent.model.default);

    agent.model.options.forEach((model, index) => {
      if (model !== agent.model.default) add(`agents.${agent.slug}.model.options[${index}]`, model);
    });
  }

  return uses;
}

/** One line on what to do about a deprecated model. */
export function describeDeprecatedModel({ model, replacement }: DeprecatedModelUse): string {
  return `${model} is deprecated by its provider and stops working when they retire it; ${
    replacement ? `switch to ${replacement}` : 'pick a current model'
  }. ${DOCS}`;
}
