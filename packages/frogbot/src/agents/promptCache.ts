import type { ModelMessage, SystemModelMessage } from 'ai';

type ProviderOptions = NonNullable<ModelMessage['providerOptions']>;

function withCacheControl(providerOptions: ProviderOptions | undefined): ProviderOptions {
  return {
    ...providerOptions,
    unknown: { ...providerOptions?.unknown, cache_control: { type: 'ephemeral' } },
  };
}

function withoutCacheControl(message: ModelMessage): ModelMessage {
  const { cache_control: _, ...unknown } = message.providerOptions?.unknown ?? {};

  if (_ === undefined) return message;

  const { unknown: __, ...providerOptions } = message.providerOptions!;

  return {
    ...message,
    providerOptions:
      Object.keys(unknown).length === 0 ? providerOptions : { ...providerOptions, unknown },
  };
}

/** The agent's system prompt as one message with a cache breakpoint after it. */
export function cachedInstructions(content: string): SystemModelMessage {
  return { role: 'system', content, providerOptions: withCacheControl(undefined) };
}

/**
 * Moves the conversation's cache breakpoint to the last message, so the next step reads everything before it from cache.
 * Earlier steps' messages come back with their breakpoint, and Anthropic allows only four per request.
 */
export function markLastMessage(messages: ModelMessage[]): ModelMessage[] {
  const last = messages.at(-1);

  if (!last) return messages;

  return [
    ...messages.slice(0, -1).map(withoutCacheControl),
    { ...last, providerOptions: withCacheControl(last.providerOptions) },
  ];
}
