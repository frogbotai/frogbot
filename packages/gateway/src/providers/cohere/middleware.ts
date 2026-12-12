import type { CohereEmbeddingModelOptions, CohereLanguageModelChatOptions } from '@ai-sdk/cohere';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { DEFAULT_MODEL_CATALOG } from '../catalog.data.js';
import type { OptionKeys } from '../types.js';

const EFFORTS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

/**
 * Translates `reasoning_effort` into Cohere's `thinking` for the models the catalog lists with
 * reasoning: `none` turns thinking off and any other effort turns it on, since Cohere takes no
 * effort level. Explicit `thinking` wins.
 */
export const cohereThinking: BeforeUpstreamHook = (args) => {
  const unknown = args.providerOptions['unknown'];
  const effort = unknown?.['reasoning_effort'];
  if (typeof effort !== 'string' || (effort !== 'none' && !EFFORTS.has(effort))) return;
  if ((args.providerOptions['cohere'] as { thinking?: unknown } | undefined)?.thinking) return;

  const entry =
    DEFAULT_MODEL_CATALOG.get(args.model) ?? DEFAULT_MODEL_CATALOG.get(`cohere/${args.model}`);

  if (!entry?.capabilities.reasoningOptions?.length) return;

  args.providerOptions['cohere'] = {
    ...(args.providerOptions['cohere'] ?? {}),
    ...({
      thinking: { type: effort === 'none' ? 'disabled' : 'enabled' },
    } satisfies CohereLanguageModelChatOptions),
  };

  delete unknown['reasoning_effort'];
};

function supportsOutputDimension(model: string): boolean {
  return !model.includes('-light-');
}

export const cohereEmbedDimensions: BeforeUpstreamHook = (args) => {
  if (args.operation !== 'embeddings') return;

  const unknown = args.providerOptions.unknown;
  const dimensions = unknown?.dimensions;
  if (typeof dimensions !== 'number') return;
  if (!supportsOutputDimension(args.model)) return;

  args.providerOptions.cohere = {
    ...(args.providerOptions.cohere ?? {}),
    ...({ outputDimension: dimensions } satisfies OptionKeys<CohereEmbeddingModelOptions>),
  };

  delete unknown.dimensions;
};

export const cohereBeforeUpstream: BeforeUpstreamHook[] = [cohereThinking, cohereEmbedDimensions];
