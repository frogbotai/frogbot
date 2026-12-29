import { fetchWithRetry } from 'frogbot/pieces';
import { z } from 'zod';

import { hubspotAuth } from './config.js';

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

export type HubSpotRequest = {
  method?: string;
  /** A path under the API root, such as `/crm/v3/owners`. */
  path: string;
  query?: Query;
  /** JSON, or `FormData` sent as multipart. */
  body?: unknown;
  signal?: AbortSignal;
};

export type HubSpotClient = ReturnType<typeof createHubSpotClient>;

export const hubspotApi = 'https://api.hubapi.com';

const hubspotErrorBody = z.object({
  message: z.string().optional(),
  category: z.string().optional(),
});

export class HubSpotError extends Error {
  readonly status: number;
  /** HubSpot's error category, such as `VALIDATION_ERROR` or `RATE_LIMITS`. */
  readonly category: string | undefined;
  readonly body: unknown;

  constructor(status: number, message: string, category: string | undefined, body: unknown) {
    super(message);
    this.name = 'HubSpotError';
    this.status = status;
    this.category = category;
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
  const parsed = hubspotErrorBody.safeParse(body);
  const category = parsed.success ? parsed.data.category : undefined;
  const detail = parsed.success && parsed.data.message ? parsed.data.message : text.slice(0, 500);
  const status = category ? `${response.status} ${category}` : String(response.status);

  return new HubSpotError(
    response.status,
    `HubSpot request failed (${status})${detail ? `: ${detail}` : ''}`,
    category,
    body,
  );
}

export function createHubSpotClient({ auth }: { auth: unknown }) {
  const authorization = `Bearer ${hubspotAuth.parse(auth).accessToken}`;

  function url(request: HubSpotRequest) {
    const path = request.path.startsWith('/') ? request.path : `/${request.path}`;
    const target = new URL(`${hubspotApi}${path}`);

    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;

      target.searchParams.set(name, Array.isArray(value) ? value.join(',') : String(value));
    }

    return target;
  }

  async function json(request: HubSpotRequest): Promise<unknown> {
    const multipart = request.body instanceof FormData;
    const isJson = request.body !== undefined && !multipart;

    const result = await fetchWithRetry(
      url(request),
      {
        method: request.method ?? 'GET',
        headers: {
          authorization,
          accept: 'application/json',
          ...(isJson ? { 'content-type': 'application/json' } : {}),
        },
        body: multipart
          ? (request.body as FormData)
          : isJson
            ? JSON.stringify(request.body)
            : undefined,
        redirect: 'error',
        signal: request.signal,
      },
      { defaultWaitSeconds: 10 },
    );

    if (!result.ok) throw await failure(result);

    const text = result.status === 204 ? '' : await result.text();

    return text ? JSON.parse(text) : undefined;
  }

  async function request<T>(schema: z.ZodType<T>, options: HubSpotRequest): Promise<T> {
    return schema.parse(await json(options));
  }

  return {
    json,
    request,
    authorize(headers: Headers) {
      headers.set('authorization', authorization);
    },
  };
}
