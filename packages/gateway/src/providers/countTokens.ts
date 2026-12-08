/** Arguments a provider's token counter receives for one `count_tokens` request. */
export type CountTokensArgs = {
  /** The provider's own model ID, after canonicalization. */
  modelId: string;
  /** The Anthropic Messages request body as the client sent it. */
  body: Record<string, unknown>;
  /** The client's request headers; only `anthropic-beta` is forwarded. */
  headers: Headers;
  signal?: AbortSignal;
};

/** Counts a Messages request's input tokens with the provider's own API. Throws when it can't. */
export type TokenCounter = (args: CountTokensArgs) => Promise<number>;

export class CountTokensError extends Error {
  override readonly name = 'CountTokensError';

  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`count_tokens failed with ${status}: ${detail.slice(0, 500)}`);
  }
}

const COUNT_FIELDS = ['messages', 'system', 'tools', 'tool_choice', 'thinking', 'mcp_servers'];

/** The fields of a Messages body that count toward its input tokens. */
export function countFields(
  body: Record<string, unknown>,
  fields: readonly string[] = COUNT_FIELDS,
): Record<string, unknown> {
  return Object.fromEntries(fields.flatMap((key) => (body[key] == null ? [] : [[key, body[key]]])));
}

type Headerish = Record<string, string | undefined> | (() => unknown) | undefined;

/** The connection settings an AI SDK model was built with: its base URL, auth headers and fetch. */
export type ModelConnection = {
  baseURL?: string;
  baseUrl?: () => string;
  url?: (args: { path: string; modelId: string }) => string;
  headers?: Headerish;
  fetch?: typeof globalThis.fetch;
};

/**
 * Reads the connection an AI SDK language model was built with, so a count goes out with the
 * same endpoint, credentials and request signing as the model's own calls.
 */
export function modelConnection(model: unknown): ModelConnection {
  const config =
    model !== null && typeof model === 'object'
      ? (model as { config?: ModelConnection | null }).config
      : undefined;

  if (config === null || typeof config !== 'object') {
    throw new Error('The model exposes no connection settings to count tokens with.');
  }

  return config;
}

export async function connectionHeaders(
  connection: ModelConnection,
  extra: Record<string, string | null | undefined>,
): Promise<Record<string, string>> {
  const base = (
    typeof connection.headers === 'function' ? await connection.headers() : connection.headers
  ) as Record<string, string | undefined> | undefined;

  return Object.fromEntries(
    Object.entries({ ...base, ...extra }).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

export async function postCount(args: {
  connection: ModelConnection;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  const fetch = args.connection.fetch ?? globalThis.fetch;
  const response = await fetch(args.url, {
    method: 'POST',
    headers: { ...args.headers, 'content-type': 'application/json' },
    body: JSON.stringify(args.body),
    signal: args.signal,
  });

  if (!response.ok) throw new CountTokensError(response.status, await response.text());

  return (await response.json()) as Record<string, unknown>;
}

/** Anthropic's `POST /messages/count_tokens` on a Messages-API connection (Anthropic, Claude on AWS, Mantle). */
export async function countAnthropicTokens(args: {
  connection: ModelConnection;
  url: string;
  count: CountTokensArgs;
}): Promise<number> {
  const { connection, url, count } = args;
  const result = await postCount({
    connection,
    url,
    headers: await connectionHeaders(connection, {
      'anthropic-version': '2023-06-01',
      'anthropic-beta': count.headers.get('anthropic-beta'),
    }),
    body: { model: count.modelId, ...countFields(count.body) },
    signal: count.signal,
  });

  if (typeof result.input_tokens !== 'number') {
    throw new Error('count_tokens answered without input_tokens.');
  }

  return result.input_tokens;
}

/** A counter for providers whose models speak the Anthropic Messages API (`anthropic`, `anthropic-aws`). */
export function anthropicTokenCounter(provider: {
  languageModel: (modelId: string) => unknown;
}): TokenCounter {
  return (count) => {
    const connection = modelConnection(provider.languageModel(count.modelId));

    return countAnthropicTokens({
      connection,
      url: `${connection.baseURL}/messages/count_tokens`,
      count,
    });
  };
}
