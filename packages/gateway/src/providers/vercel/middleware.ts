import type { BeforeUpstreamHook } from '../../hooks.js';
import { forwardLanguageParams, forwardMessageProviderOptions } from '../../utils/params.js';
import { claudeThinkingEffort } from '../anthropic/middleware.js';
import { geminiThinkingBudget } from '../google/middleware.js';
import { openaiPromptCacheBreakpoint, openaiReasoningEffort } from '../openai/middleware.js';

const CREATORS: Record<string, BeforeUpstreamHook[]> = {
  anthropic: [claudeThinkingEffort],
  google: [geminiThinkingBudget('google')],
  openai: [openaiReasoningEffort, openaiPromptCacheBreakpoint],
};

/**
 * Moves a passthrough `gateway` body field into `providerOptions.gateway`,
 * where AI Gateway reads routing options. Explicit `gateway` keys win.
 */
export const vercelGatewayOptions: BeforeUpstreamHook = (args) => {
  const unknown = args.providerOptions.unknown;
  const routing = unknown?.gateway;

  if (!routing || typeof routing !== 'object' || Array.isArray(routing)) return;

  args.providerOptions.gateway = { ...routing, ...(args.providerOptions.gateway ?? {}) };

  delete unknown.gateway;
};

/**
 * Applies the upstream creator's translation hooks, then re-homes the
 * remaining request-, message- and part-level `unknown` options under the
 * creator's namespace so they are not stranded under `providerOptions.vercel`.
 */
export const vercelCreatorOptions: BeforeUpstreamHook = async (args) => {
  const creator = args.model.split('/')[1] ?? '';
  const hooks = CREATORS[creator];

  if (!hooks) return;

  for (const hook of hooks) await hook(args);

  if (args.messages) forwardMessageProviderOptions(args.messages, creator);

  forwardLanguageParams(args.providerOptions, creator);
};

export const vercelBeforeUpstream: BeforeUpstreamHook[] = [
  vercelGatewayOptions,
  vercelCreatorOptions,
];
