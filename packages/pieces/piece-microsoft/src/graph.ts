import { fetchWithRetry } from 'frogbot/pieces';
import { z } from 'zod';

export type GraphRequest = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string | number | undefined>;
  signal?: AbortSignal;
};

/** A request Microsoft Graph refused, with its HTTP status and Graph's own error code. */
export class MicrosoftGraphError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code: string | undefined, message: string) {
    super(message);
    this.name = 'MicrosoftGraphError';
    this.status = status;
    this.code = code;
  }
}

/**
 * A Microsoft Graph client for one cloud. Paths are relative to `/v1.0`; full URLs, such as a next
 * link, must stay in that cloud. A throttled request waits for `Retry-After` and retries.
 */
export function createGraphClient({
  graphUrl,
  accessToken,
}: {
  graphUrl: string;
  accessToken: (signal?: AbortSignal) => string | Promise<string>;
}) {
  function assertGraphUrl(target: URL) {
    if (
      target.origin !== graphUrl ||
      target.username ||
      target.password ||
      !target.pathname.startsWith('/v1.0/')
    ) {
      throw new Error('Microsoft Graph URL must stay within the configured cloud.');
    }
  }

  function url(pathOrUrl: string, query?: GraphRequest['query']) {
    const target = /^[a-z][a-z\d+.-]*:/i.test(pathOrUrl)
      ? new URL(pathOrUrl)
      : new URL(`${graphUrl}/v1.0${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`);

    assertGraphUrl(target);

    for (const [name, value] of Object.entries(query ?? {})) {
      if (value !== undefined) target.searchParams.set(name, String(value));
    }

    return target;
  }

  async function raw(path: string, options: GraphRequest = {}) {
    const target = url(path, options.query);

    const response = await fetchWithRetry(target, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${await accessToken(options.signal)}`,
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: 'error',
      signal: options.signal,
    });

    if (!response.ok) throw await failure(response);

    return response;
  }

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    options?: GraphRequest,
  ): Promise<T> {
    const response = await raw(path, options);
    const text = await response.text();

    return schema.parse(text ? JSON.parse(text) : {});
  }

  async function page<T>(pathOrNextLink: string, item: z.ZodType<T>, options?: GraphRequest) {
    const result = await request(pathOrNextLink, graphPage(item), options);

    return {
      value: result.value,
      nextLink: result['@odata.nextLink'] ?? null,
      deltaLink: result['@odata.deltaLink'] ?? null,
    };
  }

  async function list<T>(path: string, item: z.ZodType<T>, options?: GraphRequest) {
    const { value: items, ...first } = await page(path, item, options);
    let next = first.nextLink;

    while (next) {
      const result = await page(next, item, { signal: options?.signal });

      items.push(...result.value);
      next = result.nextLink;
    }

    return items;
  }

  return {
    baseUrl: graphUrl,
    raw,
    request,
    page,
    list,
    async authorize(target: URL, headers: Headers, signal?: AbortSignal) {
      assertGraphUrl(target);
      headers.set('authorization', `Bearer ${await accessToken(signal)}`);
    },
  };
}

const graphError = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().optional() }),
});

const graphPage = <T extends z.ZodType>(item: T) =>
  z.object({
    value: z.array(item),
    '@odata.nextLink': z.string().optional(),
    '@odata.deltaLink': z.string().optional(),
  });

async function failure(response: Response) {
  const text = await response.text().catch(() => '');
  const parsed = graphError.safeParse(parseJson(text));
  const code = parsed.data?.error.code;
  const detail = parsed.data?.error.message ?? text;

  return new MicrosoftGraphError(
    response.status,
    code,
    `Microsoft Graph request failed (${response.status}${code ? ` ${code}` : ''})${detail ? `: ${detail}` : ''}`,
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
