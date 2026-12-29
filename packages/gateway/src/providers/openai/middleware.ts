import type {
  OpenAIEmbeddingModelOptions,
  OpenAILanguageModelResponsesOptions,
} from '@ai-sdk/openai';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { effortFromBudget } from '../../utils/params.js';

/**
 * OpenAI reasoning effort middleware.
 *
 * Reads `providerOptions.anthropic.thinking.budget_tokens` (the Anthropic-native
 * param) and maps it back to `providerOptions.openai.reasoningEffort` for
 * o-series models (o1, o3, o4-mini, etc.).
 *
 * Pass-through: if `providerOptions.openai.reasoningEffort` is already set
 * explicitly, this hook does nothing (explicit config wins). Also skips
 * non-reasoning models (only applies to `o1*`, `o3*`, `o4*` prefixes).
 */
export const openaiReasoningEffort: BeforeUpstreamHook = (args) => {
  const modelName = args.model.split('/').pop() ?? '';
  if (!isReasoningModel(modelName)) return;

  const openaiOpts = args.providerOptions['openai'] as { reasoningEffort?: string } | undefined;
  if (openaiOpts?.reasoningEffort) return;

  const anthropicOpts = args.providerOptions['anthropic'] as
    { thinking?: { budget_tokens?: number } } | undefined;

  const budgetTokens = anthropicOpts?.thinking?.budget_tokens;
  if (!budgetTokens || budgetTokens <= 0) return;

  const effort = effortFromBudget(budgetTokens, args.params?.maxOutputTokens);
  if (!effort) return;

  args.providerOptions['openai'] = {
    ...(args.providerOptions['openai'] ?? {}),
    ...({ reasoningEffort: effort } satisfies OpenAILanguageModelResponsesOptions),
  };
};

export const openaiEmbedDimensions: BeforeUpstreamHook = (args) => {
  if (args.operation !== 'embeddings') return;

  const unknown = args.providerOptions.unknown;
  if (!unknown) return;

  const { dimensions, user } = unknown;

  const options = {
    ...(typeof dimensions === 'number'
      ? ({ dimensions } satisfies OpenAIEmbeddingModelOptions)
      : {}),
    ...(typeof user === 'string' ? ({ user } satisfies OpenAIEmbeddingModelOptions) : {}),
  };

  if (typeof dimensions === 'number') delete unknown.dimensions;
  if (typeof user === 'string') delete unknown.user;

  const openai = { ...(args.providerOptions.openai ?? {}), ...options };

  if (Object.keys(openai).length > 0) {
    args.providerOptions.openai = openai;
  }
};

type Markable = { providerOptions?: Record<string, Record<string, unknown>> };

type MarkableMessage = Markable & { role: string; content: string | Markable[] };

function takeCacheControl(target: Markable): boolean {
  const { providerOptions } = target;
  const cacheControl = providerOptions?.unknown?.cache_control;
  if (!cacheControl || typeof cacheControl !== 'object') return false;

  delete providerOptions.unknown.cache_control;
  if (Object.keys(providerOptions.unknown).length === 0) delete providerOptions.unknown;
  if (Object.keys(providerOptions).length === 0) delete target.providerOptions;

  return true;
}

function addBreakpoint(target: Markable): void {
  target.providerOptions = {
    ...target.providerOptions,
    openai: { ...target.providerOptions?.openai, promptCacheBreakpoint: { mode: 'explicit' } },
  };
}

function addMessageBreakpoint(message: MarkableMessage): void {
  if (message.role === 'system' || typeof message.content !== 'string') {
    addBreakpoint(message);

    return;
  }

  const part: Markable & { type: 'text'; text: string } = { type: 'text', text: message.content };

  addBreakpoint(part);
  message.content = [part];
}

/**
 * Turns `cache_control` marks into OpenAI's prompt cache breakpoints on the models that take them,
 * and drops the marks on every other model. A mark on the request goes on the last message.
 */
export const openaiPromptCacheBreakpoint: BeforeUpstreamHook = (args) => {
  const explicit = supportsExplicitCacheBreakpoints(args.model.split('/').pop() ?? '');
  const messages = (args.messages ?? []) as MarkableMessage[];

  for (const message of messages) {
    if (takeCacheControl(message) && explicit) addMessageBreakpoint(message);
    if (!Array.isArray(message.content)) continue;

    for (const part of message.content) {
      if (takeCacheControl(part) && explicit) addBreakpoint(part);
    }
  }

  const request: Markable = { providerOptions: args.providerOptions };
  const lastMessage = messages.at(-1);

  if (lastMessage && takeCacheControl(request) && explicit) addMessageBreakpoint(lastMessage);
};

function supportsExplicitCacheBreakpoints(modelName: string): boolean {
  const match = /^gpt-(\d+)(?:\.(\d+))?/.exec(modelName);

  if (!match) return false;

  const major = Number(match[1]);
  const minor = Number(match[2] ?? 0);

  return major > 5 || (major === 5 && minor >= 6);
}

function isReasoningModel(modelName: string): boolean {
  return /^o[134]/.test(modelName);
}

/**
 * All OpenAI beforeUpstream hooks, in registration order.
 */
export const openaiBeforeUpstream: BeforeUpstreamHook[] = [
  openaiReasoningEffort,
  openaiEmbedDimensions,
  openaiPromptCacheBreakpoint,
];
