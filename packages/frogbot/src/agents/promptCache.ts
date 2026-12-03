import type { ModelMessage, SystemModelMessage } from 'ai';

type ProviderOptions = NonNullable<ModelMessage['providerOptions']>;

type CacheTtl = '5m' | '1h';

type Marked = { providerOptions?: ProviderOptions };

function withCacheControl(
  providerOptions: ProviderOptions | undefined,
  ttl: CacheTtl,
): ProviderOptions {
  return {
    ...providerOptions,
    unknown: {
      ...providerOptions?.unknown,
      cache_control: ttl === '1h' ? { type: 'ephemeral', ttl } : { type: 'ephemeral' },
    },
  };
}

function withoutCacheControl<T extends Marked>(item: T): T {
  const { cache_control: _, ...unknown } = item.providerOptions?.unknown ?? {};

  if (_ === undefined) return item;

  const { unknown: __, ...providerOptions } = item.providerOptions!;

  return {
    ...item,
    providerOptions:
      Object.keys(unknown).length === 0 ? providerOptions : { ...providerOptions, unknown },
  };
}

function withoutAnyCacheControl(message: ModelMessage): ModelMessage {
  const stripped = withoutCacheControl(message);

  if (typeof stripped.content === 'string') return stripped;

  return { ...stripped, content: stripped.content.map(withoutCacheControl) } as ModelMessage;
}

function hasHourTtl(item: object): boolean {
  const options = 'providerOptions' in item ? (item.providerOptions as ProviderOptions) : undefined;

  return [
    options?.anthropic?.cacheControl,
    options?.unknown?.cache_control,
    options?.bedrock?.cachePoint,
  ].some((marker) => (marker as { ttl?: unknown } | undefined)?.ttl === '1h');
}

function carriesHourTtl(message: ModelMessage): boolean {
  return (
    hasHourTtl(message) ||
    (typeof message.content !== 'string' && message.content.some((part) => hasHourTtl(part)))
  );
}

/** The agent's system prompt as one message with a cache breakpoint after it. */
export function cachedInstructions(content: string, ttl: CacheTtl = '5m'): SystemModelMessage {
  return { role: 'system', content, providerOptions: withCacheControl(undefined, ttl) };
}

/** The TTL a step's markers use: 1 hour when a breakpoint that stays in the prompt already uses it, since Anthropic rejects a 5-minute breakpoint ahead of a 1-hour one. */
export function cacheTtl(messages: ModelMessage[]): CacheTtl {
  const last = messages.at(-1);
  const earlier = messages.slice(0, -1).map(withoutAnyCacheControl);

  return [...earlier, ...(last ? [last] : [])].some(carriesHourTtl) ? '1h' : '5m';
}

/**
 * Moves the conversation's cache breakpoint to the last message, so the next step reads everything before it from cache.
 * Earlier messages lose the `unknown.cache_control` markers that earlier steps or the caller put on them or their
 * parts, which keeps the request within Anthropic's four breakpoints.
 */
export function markLastMessage(
  messages: ModelMessage[],
  ttl: CacheTtl = cacheTtl(messages),
): ModelMessage[] {
  const last = messages.at(-1);

  if (!last) return messages;

  return [
    ...messages.slice(0, -1).map(withoutAnyCacheControl),
    { ...last, providerOptions: withCacheControl(last.providerOptions, ttl) },
  ];
}
