import type { BeforeUpstreamHook } from '../../hooks.js';
import { forwardLanguageParams, forwardMessageProviderOptions } from '../../utils/params.js';
import { claudeThinkingEffort } from '../anthropic/middleware.js';
import { geminiThinkingBudget, googleEmbedDimensions } from '../google/middleware.js';
import { isVertexAnthropicModel } from './models.js';

/**
 * Claude on Vertex reads `anthropic` options, so this maps `reasoning_effort`
 * to Anthropic thinking and re-homes the request-, message- and part-level
 * `unknown` options (`cache_control` included) under `anthropic`.
 */
export const vertexClaudeOptions: BeforeUpstreamHook = async (args) => {
  await claudeThinkingEffort(args);

  if (args.messages) forwardMessageProviderOptions(args.messages, 'anthropic');

  forwardLanguageParams(args.providerOptions, 'anthropic');
};

const vertexGeminiThinkingBudget = geminiThinkingBudget('vertex');

/** Runs the Claude or the Gemini translation, by the model's catalog adapter. */
export const vertexModelOptions: BeforeUpstreamHook = (args) =>
  isVertexAnthropicModel(args.model) ? vertexClaudeOptions(args) : vertexGeminiThinkingBudget(args);

/**
 * All Vertex beforeUpstream hooks, in registration order.
 */
export const vertexBeforeUpstream: BeforeUpstreamHook[] = [
  vertexModelOptions,
  googleEmbedDimensions,
];
