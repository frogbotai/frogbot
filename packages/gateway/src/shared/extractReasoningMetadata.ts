export type ReasoningMetadata = {
  redactedData?: string;
  signature?: string;
};

function fromFields(fields: Record<string, unknown>): ReasoningMetadata | undefined {
  const redactedData = typeof fields.redactedData === 'string' ? fields.redactedData : undefined;
  const signature = typeof fields.signature === 'string' ? fields.signature : undefined;

  return redactedData !== undefined || signature !== undefined
    ? { redactedData, signature }
    : undefined;
}

function fromReasoningDetails(details: unknown): ReasoningMetadata | undefined {
  if (!Array.isArray(details)) return undefined;

  for (const detail of details) {
    if (!detail || typeof detail !== 'object') continue;

    const { type, data, signature } = detail as Record<string, unknown>;

    if (type === 'reasoning.encrypted' && typeof data === 'string') return { redactedData: data };

    if (typeof signature === 'string' && signature.length > 0) return { signature };
  }

  return undefined;
}

export function extractReasoningMetadata(
  providerMetadata?: Record<string, Record<string, unknown>>,
): ReasoningMetadata {
  if (!providerMetadata) return {};

  for (const metadata of Object.values(providerMetadata)) {
    if (!metadata || typeof metadata !== 'object') continue;

    const found = fromFields(metadata) ?? fromReasoningDetails(metadata.reasoning_details);

    if (found) return found;
  }

  return {};
}
