import { fetchWithRetry } from 'frogbot/pieces';
import { z } from 'zod';

import { asanaAuth } from './config.js';

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

export type AsanaRequest = {
  method?: string;
  /** A path under the API root, such as `/tasks/1203`. */
  path: string;
  query?: Query;
  /** Sent as Asana's `{ data }` envelope. */
  body?: unknown;
  signal?: AbortSignal;
};

export type AsanaClient = ReturnType<typeof createAsanaClient>;

export const asanaApi = 'https://app.asana.com/api/1.0';

const asanaErrorBody = z.object({
  errors: z.array(z.object({ message: z.string().optional() })).optional(),
});

export class AsanaError extends Error {
  readonly status: number;
  /** The parsed response body, such as the fresh `sync` token on an Events API 412. */
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = 'AsanaError';
    this.status = status;
    this.body = body;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function failure(response: Response) {
  const text = await response.text().catch(() => '');
  const body = parseJson(text);
  const parsed = asanaErrorBody.safeParse(body);
  const detail = parsed.success
    ? (parsed.data.errors ?? [])
        .map((error) => error.message)
        .filter(Boolean)
        .join('; ')
    : text.slice(0, 500);

  return new AsanaError(
    response.status,
    `Asana request failed (${response.status})${detail ? `: ${detail}` : ''}`,
    body,
  );
}

export function createAsanaClient({ auth }: { auth: unknown }) {
  const authorization = `Bearer ${asanaAuth.parse(auth).accessToken}`;

  function url(request: AsanaRequest) {
    const path = request.path.startsWith('/') ? request.path : `/${request.path}`;
    const target = new URL(`${asanaApi}${path}`);

    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value === undefined) continue;

      target.searchParams.set(name, Array.isArray(value) ? value.join(',') : String(value));
    }

    return target;
  }

  async function json(request: AsanaRequest): Promise<unknown> {
    const response = await fetchWithRetry(url(request), {
      method: request.method ?? 'GET',
      headers: {
        authorization,
        accept: 'application/json',
        ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: request.body === undefined ? undefined : JSON.stringify({ data: request.body }),
      redirect: 'error',
      signal: request.signal,
    });

    if (!response.ok) throw await failure(response);

    const text = response.status === 204 ? '' : await response.text();

    return text ? JSON.parse(text) : undefined;
  }

  async function data<T>(schema: z.ZodType<T>, request: AsanaRequest): Promise<T> {
    return z.object({ data: schema }).parse(await json(request)).data;
  }

  return {
    json,
    data,
    authorize(headers: Headers) {
      headers.set('authorization', authorization);
    },
  };
}
