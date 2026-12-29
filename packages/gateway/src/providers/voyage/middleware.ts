import type { VoyageEmbeddingModelOptions } from '@ai-sdk/voyage';

import type { BeforeUpstreamHook } from '../../hooks.js';
import { embedDimensions } from '../embedDimensions.js';

export const voyageEmbedDimensions = embedDimensions(
  'voyage',
  (dimensions) => ({ outputDimension: dimensions }) satisfies VoyageEmbeddingModelOptions,
);

export const voyageBeforeUpstream: BeforeUpstreamHook[] = [voyageEmbedDimensions];
