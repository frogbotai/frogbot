import type { ModelMessage, SystemModelMessage } from 'ai';

type ProviderOptions = NonNullable<ModelMessage['providerOptions']>;

/** How long a cache breakpoint keeps the prefix before it. */
export type CacheTtl = '5m' | '1h';

/** An agent's `promptCache.ttl`: a fixed TTL, or `'auto'` for 1 hour when a person paces the run. */
export type PromptCacheTtl = CacheTtl | 'auto';

const MAX_BREAKPOINTS = 4;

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

/** The message without core's `unknown.cache_control` markers on it or its parts. */
export function withoutAnyCacheControl(message: ModelMessage): ModelMessage {
  const stripped = withoutCacheControl(message);

  if (typeof stripped.content === 'string') return stripped;

  return { ...stripped, content: stripped.content.map(withoutCacheControl) } as ModelMessage;
}

function providerOptionsOf(item: unknown): ProviderOptions | undefined {
  return item && typeof item === 'object' && 'providerOptions' in item
    ? (item.providerOptions as ProviderOptions)
    : undefined;
}

function toolOutputOptions(item: object): (ProviderOptions | undefined)[] {
  const output = 'output' in item ? item.output : undefined;

  if (!output || typeof output !== 'object') return [];

  const parts =
    'type' in output && output.type === 'content' && 'value' in output ? output.value : [];

  return [output, ...(Array.isArray(parts) ? parts : [])].map(providerOptionsOf);
}

function markers(options: ProviderOptions | undefined): unknown[] {
  return [
    options?.anthropic?.cacheControl,
    options?.anthropic?.cache_control,
    options?.unknown?.cache_control,
    options?.amazonBedrock?.cachePoint,
    options?.bedrock?.cachePoint,
  ];
}

function callerMarkers(options: ProviderOptions | undefined): number {
  return markers({ ...options, unknown: {} }).filter(Boolean).length > 0 ? 1 : 0;
}

function markerTtls(item: object): unknown[] {
  return [providerOptionsOf(item), ...toolOutputOptions(item)].flatMap((options) =>
    markers(options).flatMap((marker) => (marker ? [(marker as { ttl?: unknown }).ttl] : [])),
  );
}

function hasHourTtl(item: object): boolean {
  return markerTtls(item).includes('1h');
}

function hasShortTtl(item: object): boolean {
  return markerTtls(item).some((ttl) => ttl !== '1h');
}

function partBreakpoints(part: object): number {
  return [providerOptionsOf(part), ...toolOutputOptions(part)].reduce(
    (count, options) => count + callerMarkers(options),
    0,
  );
}

function messageBreakpoints(message: ModelMessage): number {
  const onMessage = callerMarkers(message.providerOptions);

  if (typeof message.content === 'string') return onMessage;

  return onMessage + message.content.reduce((count, part) => count + partBreakpoints(part), 0);
}

/**
 * Breakpoints the caller set under provider keys, which core never moves or strips. A marker on a message and one on its
 * last part count as two, since Bedrock sends a cachePoint for each.
 */
export function callerBreakpoints(messages: readonly ModelMessage[]): number {
  return messages.reduce((count, message) => count + messageBreakpoints(message), 0);
}

/**
 * Which of core's two breakpoints fit beside the caller's within Claude's four: the newest message's first, since it
 * drives each step's cache reads, then the system prompt's, which any earlier caller breakpoint already covers.
 */
export function coreBreakpoints(messages: readonly ModelMessage[]): {
  tail: boolean;
  system: boolean;
} {
  const spare = MAX_BREAKPOINTS - callerBreakpoints(messages);

  return { tail: spare >= 1, system: spare >= 2 };
}

/** The run's base TTL: the agent's setting, or for `'auto'`, 1 hour when a person reads and replies between turns. */
export function runCacheTtl(setting: PromptCacheTtl | undefined, humanPaced: boolean): CacheTtl {
  if (setting === '5m' || setting === '1h') return setting;

  return humanPaced ? '1h' : '5m';
}

function carriesShortTtl(message: ModelMessage): boolean {
  return (
    hasShortTtl(message) ||
    (typeof message.content !== 'string' && message.content.some((part) => hasShortTtl(part)))
  );
}

function carriesHourTtl(message: ModelMessage): boolean {
  return (
    hasHourTtl(message) ||
    (typeof message.content !== 'string' && message.content.some((part) => hasHourTtl(part)))
  );
}

/**
 * The agent's system prompt as a message with a cache breakpoint after it, then any per-chat `tail` messages without
 * one, so the cached part stays the same across chats.
 */
export function cachedInstructions(
  content: string,
  ttl: CacheTtl = '5m',
  tail: readonly string[] = [],
): SystemModelMessage[] {
  return [
    { role: 'system', content, providerOptions: withCacheControl(undefined, ttl) },
    ...tail.map((text): SystemModelMessage => ({ role: 'system', content: text })),
  ];
}

/** The same system messages as `cachedInstructions`, with no breakpoint, for when the caller's breakpoints fill all four. */
export function plainInstructions(
  content: string,
  tail: readonly string[] = [],
): SystemModelMessage[] {
  return [content, ...tail].map((text): SystemModelMessage => ({ role: 'system', content: text }));
}

/** The system prompt's TTL: 1 hour when the run's base or any breakpoint that stays in the prompt uses it, since Anthropic rejects a 5-minute breakpoint ahead of a 1-hour one. */
export function systemCacheTtl(messages: ModelMessage[], base: CacheTtl = '5m'): CacheTtl {
  if (base === '1h') return base;

  const last = messages.at(-1);
  const earlier = messages.slice(0, -1).map(withoutAnyCacheControl);

  return [...earlier, ...(last ? [last] : [])].some(carriesHourTtl) ? '1h' : '5m';
}

/** The newest message's TTL: the system prompt's, or 5 minutes after a caller's 5-minute breakpoint, which a 1-hour one can't follow. */
export function cacheTtl(messages: ModelMessage[], base: CacheTtl = '5m'): CacheTtl {
  return messages.map(withoutAnyCacheControl).some(carriesShortTtl)
    ? '5m'
    : systemCacheTtl(messages, base);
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
