import type { ReasoningFilePart, ReasoningPart } from '@ai-sdk/provider-utils';

import { extractReasoningMetadata } from './extractReasoningMetadata.js';

export function toAnthropicReasoning(reasoning: Array<ReasoningPart | ReasoningFilePart>) {
  return reasoning
    .filter((part) => part.type === 'reasoning')
    .map((part) => ({ text: part.text, ...extractReasoningMetadata(part.providerOptions) }));
}
