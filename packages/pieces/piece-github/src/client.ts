import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAuth } from './config.js';

const apiOrigin = 'https://api.github.com';

type QueryValue = boolean | number | string | undefined;

type RequestOptions = {
  body?: unknown;
  method?: string;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal | null;
};

function apiUrl(path: string) {
  if (/[\s\\\p{Cc}]/u.test(path) || path.startsWith('//')) {
    throw new Error('URL must target the GitHub API.');
  }

  let rawPath = path;

  for (let index = 0; index < 3; index++) {
    if (rawPath.split('/').some((part) => part === '.' || part === '..')) {
      throw new Error('URL must target the GitHub API.');
    }

    const decoded = decodeURIComponent(rawPath);
    if (decoded === rawPath) break;

    rawPath = decoded;
  }

  const url = new URL(path.startsWith('/') ? `${apiOrigin}${path}` : path);

  if (url.origin !== apiOrigin || url.username || url.password || url.hash) {
    throw new Error('URL must target the GitHub API.');
  }

  let decoded = url.pathname;

  for (let index = 0; index < 3; index++) {
    decoded = decodeURIComponent(decoded);

    if (
      decoded.split('/').some((part) => part === '.' || part === '..') ||
      /[\\\p{Cc}]/u.test(decoded)
    ) {
      throw new Error('URL must target the GitHub API.');
    }

    if (!/%[\da-f]{2}/i.test(decoded)) break;
  }

  return url;
}

/** The `/repos/:owner/:repo` path. */
export function repoPath({ owner, repo }: { owner: string; repo: string }) {
  return `/repos/${owner}/${repo}`;
}

export type GithubClient = ReturnType<typeof createGithubClient>;

export function createGithubClient({ auth }: { auth: unknown }) {
  const credential = githubAuth.parse(auth);
  const appAuth =
    'appId' in credential
      ? createAppAuth({
          appId: credential.appId,
          privateKey: credential.privateKey,
          installationId: credential.installationId,
        })
      : undefined;

  async function accessToken() {
    if ('accessToken' in credential) return credential.accessToken;

    const installation = await appAuth!({ type: 'installation' });

    return installation.token;
  }

  async function request<TSchema extends z.ZodType>(
    path: string,
    schema: TSchema,
    options: RequestOptions = {},
  ): Promise<z.output<TSchema>> {
    const url = apiUrl(path);

    Object.entries(options.query ?? {}).forEach(([key, value]) => {
      if (value !== undefined) url.searchParams.set(key, String(value));
    });

    const headers = new Headers({
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${await accessToken()}`,
      'x-github-api-version': '2022-11-28',
    });

    if (options.body !== undefined) headers.set('content-type', 'application/json');

    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: 'manual',
      signal: options.signal ?? undefined,
    });

    if (response.status >= 300 && response.status < 400) {
      throw new Error('GitHub API redirects are not allowed.');
    }

    const text = await response.text();

    if (!response.ok) {
      throw new Error(`GitHub request failed (${response.status}): ${text || response.statusText}`);
    }

    const value: unknown = text ? JSON.parse(text) : {};

    return schema.parse(value);
  }

  async function listAll<TSchema extends z.ZodType>(
    path: string,
    item: TSchema,
    { signal }: Pick<RequestOptions, 'signal'> = {},
  ) {
    const output: z.output<TSchema>[] = [];

    for (let page = 1; ; page++) {
      const values = await request(path, z.array(item), {
        query: { page, per_page: 100 },
        signal,
      });

      output.push(...values);

      if (values.length < 100) return output;
    }
  }

  async function authorize(url: URL, headers: Headers) {
    if (url.origin !== apiOrigin) throw new Error('URL must target the GitHub API.');

    apiUrl(url.pathname);
    headers.set('authorization', `Bearer ${await accessToken()}`);
  }

  return { request, listAll, authorize };
}
