import type { AnthropicProviderOptions } from '@ai-sdk/anthropic';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { calculateReasoningBudgetFromEffort } from '../../utils/params.js';
import { claudeAdaptiveEffort, claudeInfo } from '../reasoning.js';

/**
 * Claude thinking effort middleware.
 *
 * Reads the cross-provider `providerOptions.unknown.reasoning_effort` and maps
 * it to `providerOptions.anthropic`: a `thinking.budgetTokens` budget for the
 * manual-thinking models (Claude 3.7, 4.0–4.5), and adaptive thinking with
 * `effort` for every later Claude model.
 *
 * An explicit `providerOptions.anthropic.thinking` is kept as sent. On a later
 * Claude model the effort is added beside it; on a manual model it is ignored.
 * An explicit `providerOptions.anthropic.effort` wins over `reasoning_effort`.
 */
export const claudeThinkingEffort: BeforeUpstreamHook = (args) => {
  if (!args.model.includes('claude')) return;

  const anthropicOpts = args.providerOptions['anthropic'] as
    { thinking?: { type?: string; budgetTokens?: number }; effort?: unknown } | undefined;

  const effort = args.providerOptions['unknown']?.['reasoning_effort'];
  if (typeof effort !== 'string') return;

  if (!claudeInfo(args.model).manual) {
    const adaptiveEffort = claudeAdaptiveEffort(effort);
    if (!adaptiveEffort || anthropicOpts?.effort !== undefined) return;

    args.providerOptions['anthropic'] = {
      ...({
        thinking: { type: 'adaptive', display: 'summarized' },
      } satisfies AnthropicProviderOptions),
      ...(args.providerOptions['anthropic'] ?? {}),
      ...({ effort: adaptiveEffort } satisfies AnthropicProviderOptions),
    };

    return;
  }

  if (anthropicOpts?.thinking) return;

  const budgetTokens = calculateReasoningBudgetFromEffort(effort, args.params?.maxOutputTokens);

  if (budgetTokens <= 0) return;

  args.providerOptions['anthropic'] = {
    ...(args.providerOptions['anthropic'] ?? {}),
    ...({ thinking: { type: 'enabled', budgetTokens } } satisfies AnthropicProviderOptions),
  };
};

/** Forwards the client's end-user ID as Anthropic's `metadata.user_id`. */
export const anthropicClientUserId: BeforeUpstreamHook = (args) => {
  if (!args.clientUserId) return;

  args.providerOptions['anthropic'] = {
    ...(args.providerOptions['anthropic'] ?? {}),
    ...({ metadata: { userId: args.clientUserId } } satisfies AnthropicProviderOptions),
  };
};

/**
 * All Anthropic beforeUpstream hooks, in registration order.
 */
export const anthropicBeforeUpstream: BeforeUpstreamHook[] = [
  claudeThinkingEffort,
  anthropicClientUserId,
];
