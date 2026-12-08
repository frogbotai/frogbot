import { z } from 'zod';

import { gitlabAuth } from './config.js';

type QueryValue = boolean | number | string | readonly string[] | undefined;

type RequestOptions = {
  body?: unknown;
  method?: string;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal | null;
};

/** A failed GitLab call, with GitLab's HTTP status. */
export class GitlabError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'GitlabError';
    this.status = status;
  }
}

function errorMessage(text: string, statusText: string) {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }

  if (value && typeof value === 'object') {
    const { message, error, error_description } = value as Record<string, unknown>;
    const detail = message ?? error_description ?? error;

    if (detail !== undefined) return typeof detail === 'string' ? detail : JSON.stringify(detail);
  }

  return text.slice(0, 500) || statusText;
}

function hasControlOrBackslash(text: string) {
  return [...text].some((char) => char === '\\' || char < ' ' || char === '\u007F');
}

export type GitlabClient = ReturnType<typeof createGitlabClient>;

/**
 * Calls the GitLab REST API under `<root>/api/v4`. Every request stays on the root's origin and
 * path, and redirects are refused, so a self-managed address can't be used to reach other hosts.
 */
export function createGitlabClient({ auth, root }: { auth: unknown; root: URL }) {
  const { accessToken } = gitlabAuth.parse(auth);
  const api = `${root.href.replace(/\/+$/, '')}/api/v4`;
  const apiPath = new URL(api).pathname;

  function onApi(url: URL) {
    return url.origin === root.origin && url.pathname.startsWith(`${apiPath}/`);
  }

  function apiUrl(path: string) {
    const refused = new Error('URL must target the GitLab API.');

    if (!path.startsWith('/') || path.startsWith('//') || /[\s\\?#\p{Cc}]/u.test(path)) {
      throw refused;
    }

    for (let decoded = path, previous = ''; decoded !== previous;) {
      if (decoded.split('/').some((part) => part === '.' || part === '..')) throw refused;
      if (hasControlOrBackslash(decoded)) throw refused;

      previous = decoded;

      decoded = decoded.replace(/%[\da-f]{2}/gi, (escape) =>
        String.fromCharCode(Number.parseInt(escape.slice(1), 16)),
      );
    }

    const url = new URL(`${api}${path}`);

    if (!onApi(url) || url.username || url.password) throw refused;

    return url;
  }

  async function raw(path: string, options: RequestOptions = {}) {
    const url = apiUrl(path);

    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value === undefined) continue;

      if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(`${key}[]`, item));
      else url.searchParams.set(key, String(value));
    }

    const headers = new Headers({
      accept: 'application/json',
      authorization: `Bearer ${accessToken}`,
    });

    const { body } = options;

    if (body !== undefined && !(body instanceof FormData)) {
      headers.set('content-type', 'application/json');
    }

    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: body instanceof FormData || body === undefined ? body : JSON.stringify(body),
      redirect: 'manual',
      signal: options.signal ?? undefined,
    });

    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      throw new GitlabError(response.status, 'GitLab API redirects are not allowed.');
    }

    return response;
  }

  async function send(path: string, options: RequestOptions) {
    const response = await raw(path, options);

    if (!response.ok) {
      const text = await response.text();

      throw new GitlabError(
        response.status,
        `GitLab request failed (${response.status}): ${errorMessage(text, response.statusText)}`,
      );
    }

    return response;
  }

  async function request<TSchema extends z.ZodType>(
    path: string,
    schema: TSchema,
    options: RequestOptions = {},
  ): Promise<z.output<TSchema>> {
    const text = await (await send(path, options)).text();

    return schema.parse(text ? JSON.parse(text) : {});
  }

  async function page<TSchema extends z.ZodType>(
    path: string,
    item: TSchema,
    options: RequestOptions = {},
  ): Promise<{ items: z.output<TSchema>[]; nextPage: number | null }> {
    const response = await send(path, options);
    const next = Number(response.headers.get('x-next-page'));
    const text = await response.text();

    return {
      items: z.array(item).parse(text ? JSON.parse(text) : []),
      nextPage: Number.isInteger(next) && next > 0 ? next : null,
    };
  }

  async function text(path: string, options: RequestOptions = {}) {
    return (await send(path, options)).text();
  }

  return {
    api,
    raw,
    request,
    page,
    text,
    authorize(url: URL, headers: Headers) {
      if (!onApi(url)) throw new Error('URL must target the GitLab API.');

      apiUrl(url.pathname.slice(apiPath.length));
      headers.set('authorization', `Bearer ${accessToken}`);
    },
  };
}
