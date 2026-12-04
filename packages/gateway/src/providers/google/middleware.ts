import type { GoogleEmbeddingModelOptions, GoogleLanguageModelOptions } from '@ai-sdk/google';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { calculateReasoningBudgetFromEffort } from '../../utils/params.js';
import { reasoningForEffort } from '../reasoning.js';

const ANSWER_RESERVE_TOKENS = 1024;

/**
 * Gemini thinking middleware.
 *
 * Reads the cross-provider `providerOptions.unknown.reasoning_effort` and maps it to
 * `providerOptions[namespace].thinkingConfig` with `includeThoughts`, so chat clients get the
 * thinking text. Catalog models get the model picker's preset for the effort: `thinkingLevel` on
 * Gemini 3 and later, a budget on Gemini 2.5, and `thinkingLevel` `minimal` or `high` on Gemma,
 * which rejects a budget. Other Gemini models (Vercel-routed IDs, for example) get a token budget
 * that leaves room for the answer, since Gemini counts thinking against `maxOutputTokens`. The
 * namespace is the one the route's SDK reads: `google` on Google AI Studio and behind AI
 * Gateway, `vertex` on Vertex AI.
 *
 * Pass-through: if `providerOptions[namespace].thinkingConfig` is already set
 * explicitly, this hook does nothing.
 */
export function geminiThinkingBudget(namespace: string): BeforeUpstreamHook {
  return (args) => {
    if (args.model.includes('claude')) return;

    const options = args.providerOptions[namespace] as
      { thinkingConfig?: { thinkingBudget?: number } } | undefined;

    if (options?.thinkingConfig) return;

    const effort = args.providerOptions['unknown']?.['reasoning_effort'];
    if (typeof effort !== 'string') return;

    const id = args.model.startsWith(`${namespace}/`) ? args.model : `${namespace}/${args.model}`;
    const preset = reasoningForEffort(id, effort)?.[namespace];

    if (preset) {
      args.providerOptions[namespace] = { ...(args.providerOptions[namespace] ?? {}), ...preset };

      return;
    }

    if (!args.model.includes('gemini')) return;

    const maxOutputTokens = args.params?.maxOutputTokens;
    const budgetTokens = Math.min(
      calculateReasoningBudgetFromEffort(effort, maxOutputTokens),
      maxOutputTokens === undefined ? Infinity : maxOutputTokens - ANSWER_RESERVE_TOKENS,
    );

    if (budgetTokens <= 0) return;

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
