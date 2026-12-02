import type { GoogleEmbeddingModelOptions, GoogleLanguageModelOptions } from '@ai-sdk/google';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { calculateReasoningBudgetFromEffort } from '../../utils/params.js';

/**
 * Gemini thinking budget middleware.
 *
 * Reads the cross-provider `providerOptions.unknown.reasoning_effort` and maps
 * it to `providerOptions[namespace].thinkingConfig.thinkingBudget` for Gemini
 * models. The namespace is the one the route's SDK reads: `google` on Google AI Studio and
 * behind AI Gateway, `vertex` on Vertex AI.
 *
 * Pass-through: if `providerOptions[namespace].thinkingConfig` is already set
 * explicitly, this hook does nothing.
 */
export function geminiThinkingBudget(namespace: string): BeforeUpstreamHook {
  return (args) => {
    if (!args.model.includes('gemini')) return;

    const options = args.providerOptions[namespace] as
      { thinkingConfig?: { thinkingBudget?: number } } | undefined;

    if (options?.thinkingConfig) return;

    const effort = args.providerOptions['unknown']?.['reasoning_effort'];
    if (typeof effort !== 'string') return;

    const budgetTokens = calculateReasoningBudgetFromEffort(effort, args.params?.maxOutputTokens);

    if (budgetTokens <= 0) return;

    args.providerOptions[namespace] = {
      ...(args.providerOptions[namespace] ?? {}),
      ...({
        thinkingConfig: { thinkingBudget: budgetTokens },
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
