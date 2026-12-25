import type { GoogleEmbeddingModelOptions, GoogleLanguageModelOptions } from '@ai-sdk/google';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { calculateReasoningBudgetFromEffort } from '../../utils/params.js';
import { DEFAULT_MODEL_CATALOG } from '../catalog.data.js';
import { reasoningForEffort } from '../reasoning.js';

const ANSWER_RESERVE_TOKENS = 1024;
const MIN_BUDGET_TOKENS = 1024;

/**
 * Gemini thinking middleware.
 *
 * Reads the cross-provider `providerOptions.unknown.reasoning_effort` and maps it to
 * `providerOptions[namespace].thinkingConfig` with `includeThoughts`, so chat clients get the
 * thinking text. Level and on/off models get the model picker's preset for the effort:
 * `thinkingLevel` on Gemini 3 and later, where `none` sends the lowest level because thinking
 * can't be turned off, and `thinkingLevel` `minimal` or `high` on Gemma, which rejects a budget.
 * Budget models (Gemini 2.5, and Gemini IDs the catalog lacks) get a budget sized from the effort
 * and `maxOutputTokens`, within the catalog's limits and leaving 1,024 tokens for the answer, since
 * Gemini counts thinking against `maxOutputTokens`. When there isn't room for a budget Gemini
 * accepts, it sends none rather than one Gemini rejects. `none` turns a budget model's thinking
 * off. The
 * namespace is the one the route's SDK reads: `google` on Google AI Studio and behind AI
 * Gateway, `vertex` on Vertex AI.
 *
 * Pass-through: if `providerOptions[namespace].thinkingConfig` is already set
 * explicitly, this hook does nothing.
 */
export function geminiThinkingBudget(namespace: string): BeforeUpstreamHook {
  return (args) => {
    if (args.model.includes('claude')) return;

    const current = args.providerOptions[namespace] as
      { thinkingConfig?: { thinkingBudget?: number } } | undefined;

    if (current?.thinkingConfig) return;

    const effort = args.providerOptions['unknown']?.['reasoning_effort'];
    if (typeof effort !== 'string') return;

    const id = args.model.startsWith(`${namespace}/`) ? args.model : `${namespace}/${args.model}`;
    const entry = DEFAULT_MODEL_CATALOG.get(args.model) ?? DEFAULT_MODEL_CATALOG.get(id);
    const options = entry?.capabilities.reasoningOptions ?? [];
    const budget = options.find((option) => option.type === 'budget_tokens');
    const effortOption = options.find((option) => option.type === 'effort');
    const levels = budget ? [] : (effortOption?.values ?? []);

    const applied =
      effort === 'none' && levels.length > 0 && !levels.includes('none') ? 'minimal' : effort;

    const preset =
      budget && effort !== 'none' ? undefined : reasoningForEffort(id, applied, entry)?.[namespace];

    if (preset) {
      args.providerOptions[namespace] = { ...(args.providerOptions[namespace] ?? {}), ...preset };

      return;
    }

    if (!args.model.includes('gemini')) return;

    const maxOutputTokens = args.params?.maxOutputTokens;
    const budgetTokens = Math.min(
      calculateReasoningBudgetFromEffort(effort, maxOutputTokens),
      budget?.max ?? Infinity,
      maxOutputTokens === undefined ? Infinity : maxOutputTokens - ANSWER_RESERVE_TOKENS,
    );

    if (budgetTokens <= 0 || budgetTokens < Math.max(budget?.min ?? 0, MIN_BUDGET_TOKENS)) return;

    args.providerOptions[namespace] = {
      ...(args.providerOptions[namespace] ?? {}),
      ...({
        thinkingConfig: { thinkingBudget: budgetTokens, includeThoughts: true },
      } satisfies GoogleLanguageModelOptions),
    };
  };
}

export const googleEmbedDimensions: BeforeUpstreamHook = (args) => {
  if (args.operation !== 'embeddings') return;

  const unknown = args.providerOptions.unknown;
  const dimensions = unknown?.dimensions;
  if (typeof dimensions !== 'number') return;

  args.providerOptions.google = {
    ...(args.providerOptions.google ?? {}),
    ...({ outputDimensionality: dimensions } satisfies GoogleEmbeddingModelOptions),
  };

  delete unknown.dimensions;
};

export const googleBeforeUpstream: BeforeUpstreamHook[] = [
  geminiThinkingBudget('google'),
  googleEmbedDimensions,
];
