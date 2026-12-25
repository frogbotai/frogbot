import { z } from 'zod';

import { notionAuth } from './config.js';
import { notionList } from './schemas.js';

type QueryValue = boolean | number | string | string[] | undefined;

/** The Notion API version every request sends. */
export const notionVersion = '2026-12-01';

/** A failed Notion API request, with the HTTP status and Notion's error code. */
export class NotionApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
  ) {
    super(message);
    this.name = 'NotionApiError';
  }
}

export type NotionClient = ReturnType<typeof createNotionClient>;

export function createNotionClient({ auth }: { auth: unknown }) {
  const { accessToken } = notionAuth.parse(auth);

  async function request({
    method = 'GET',
    path,
    query,
    body,
    signal,
    redirect,
  }: {
    method?: string;
    path: string;
    query?: Record<string, QueryValue>;
    body?: unknown;
    signal?: AbortSignal;
    redirect?: RequestRedirect;
  }) {
    if (!path.startsWith('/') || path.split('/').includes('..')) {
      throw new Error('Notion request path must be API-relative without parent segments.');
    }

    const url = new URL(`https://api.notion.com/v1${path}`);

    Object.entries(query ?? {}).forEach(([key, value]) => {
      if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, item));
      else if (value !== undefined) url.searchParams.set(key, String(value));
    });

    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'notion-version': notionVersion,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect,
      signal,
    });

    if (redirect === 'manual' && response.status >= 300 && response.status < 400) {
      throw new Error(
        `Notion API redirected (${response.status}) to ${response.headers.get('location')}.`,
      );
    }

    const value: unknown = await response.json();

    if (!response.ok) {
      const detail = z
        .object({ message: z.string().optional(), code: z.string().optional() })
        .passthrough()
        .safeParse(value);

      throw new NotionApiError(
        `Notion request failed (${response.status}): ${detail.success ? (detail.data.message ?? response.statusText) : response.statusText}`,
        response.status,
        detail.data?.code,
      );
    }

    return value;
  }

  async function listAll({
    path,
    body,
    query,
    signal,
  }: {
    path: string;
    body?: Record<string, unknown>;
    query?: Record<string, QueryValue>;
    signal?: AbortSignal;
  }) {
    const results: z.output<typeof notionList>['results'] = [];
    let cursor: string | undefined;

    do {
      const value = body
        ? await request({
            method: 'POST',
            path,
            query,
            body: { ...body, start_cursor: cursor },
            signal,
          })
        : await request({ path, query: { ...query, start_cursor: cursor }, signal });

      const page = notionList.parse(value);

      results.push(...page.results);
      cursor = page.next_cursor ?? undefined;
    } while (cursor);

    return results;
  }

  function authorize(headers: Headers) {
    headers.set('authorization', `Bearer ${accessToken}`);
  }

  return { request, listAll, authorize };
}
