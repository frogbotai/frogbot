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
 * Pass-through: if `providerOptions.anthropic.thinking` is already set
 * explicitly, this hook does nothing (explicit config wins).
 */
export const claudeThinkingEffort: BeforeUpstreamHook = (args) => {
  if (!args.model.includes('claude')) return;

  const anthropicOpts = args.providerOptions['anthropic'] as
    { thinking?: { type?: string; budgetTokens?: number } } | undefined;

  if (anthropicOpts?.thinking) return;

  const effort = args.providerOptions['unknown']?.['reasoning_effort'];
  if (typeof effort !== 'string') return;

  if (!claudeInfo(args.model).manual) {
    const adaptiveEffort = claudeAdaptiveEffort(effort);
    if (!adaptiveEffort) return;

    args.providerOptions['anthropic'] = {
      ...(args.providerOptions['anthropic'] ?? {}),
      thinking: { type: 'adaptive', display: 'summarized' },
      effort: adaptiveEffort,
    };

    return;
  }

  const budgetTokens = calculateReasoningBudgetFromEffort(effort, args.params?.maxOutputTokens);

  if (budgetTokens <= 0) return;

  args.providerOptions['anthropic'] = {
    ...(args.providerOptions['anthropic'] ?? {}),
    thinking: { type: 'enabled', budgetTokens },
  };
};

/**
 * All Anthropic beforeUpstream hooks, in registration order.
 */
export const anthropicBeforeUpstream: BeforeUpstreamHook[] = [claudeThinkingEffort];
