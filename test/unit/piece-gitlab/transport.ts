import { readFileSync } from 'node:fs';

import { vi } from 'vitest';

export const baseUrl = 'https://gitlab.example.com/gitlab';
export const apiRoot = `${baseUrl}/api/v4`;
export const projectPath = 'diaspora/diaspora-client';

const project = `/projects/${encodeURIComponent(projectPath)}`;

/** A GitLab API response recorded from the GitLab REST API docs, under `fixtures/`. */
export function fixture<T = Record<string, unknown>>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as T;
}

export function json(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function list(name: string) {
  return json([fixture(name)], 200, { 'x-next-page': '' });
}

const routes: [string, RegExp, () => Response][] = [
  ['GET', /^\/user$/, () => json(fixture('user'))],
  ['GET', /^\/projects$/, () => list('project')],
  ['GET', new RegExp(`^${project}$`), () => json(fixture('project'))],
  ['POST', /\/hooks$/, () => json(fixture('hook'), 201)],
  ['DELETE', /\/hooks\/\d+$/, () => new Response(null, { status: 204 })],
  ['GET', /\/merge_requests$/, () => list('merge-request')],
  ['POST', /\/merge_requests$/, () => json(fixture('merge-request'), 201)],
  ['GET', /\/merge_requests\/7$/, () => json(fixture('merge-request'))],
  ['PUT', /\/merge_requests\/7$/, () => json(fixture('merge-request'))],
  ['POST', /\/(merge_requests\/7|issues\/12)\/notes$/, () => json(fixture('note'), 201)],
  ['POST', /\/approve$/, () => json(fixture('approvals'), 201)],
  ['POST', /\/unapprove$/, () => json(fixture('approvals'), 201)],
  ['GET', /\/diffs$/, () => list('diff')],
  ['GET', /\/merge_requests\/7\/commits$/, () => list('commit')],
  ['GET', /\/discussions$/, () => list('discussion')],
  ['POST', /\/merge_requests\/7\/discussions$/, () => json(fixture('discussion'), 201)],
  ['GET', /\/discussions\/[\da-f]+$/, () => json(fixture('discussion'))],
  ['PUT', /\/discussions\/[\da-f]+$/, () => json(fixture('discussion'))],
  ['POST', /\/discussions\/[\da-f]+\/notes$/, () => json(fixture('note'), 201)],
  ['GET', /\/issues$/, () => list('issue')],
  ['POST', /\/issues$/, () => json(fixture('issue'), 201)],
  ['GET', /\/issues\/12$/, () => json(fixture('issue'))],
  ['PUT', /\/issues\/12$/, () => json(fixture('issue'))],
  ['GET', /\/pipelines$/, () => list('pipeline')],
  ['GET', /\/pipelines\/46$/, () => json(fixture('pipeline'))],
  ['GET', /\/pipelines\/46\/jobs$/, () => list('job')],
  ['POST', /\/pipelines\/46\/retry$/, () => json(fixture('pipeline'), 201)],
  [
    'GET',
    /\/jobs\/7\/trace$/,
    () => new Response('Running with gitlab-runner\nJob failed: exit code 1\n'),
  ],
  ['POST', /\/jobs\/7\/(retry|play|cancel)$/, () => json(fixture('job'), 201)],
  ['POST', /\/statuses\/[\da-f]+$/, () => json(fixture('commit-status'), 201)],
  ['GET', /\/repository\/files\/app%2Fmodels%2Fkey\.rb$/, () => json(fixture('file'))],
  [
    'GET',
    /\/repository\/files\/app%2Fmodels%2Fkey\.rb\/raw$/,
    () => new Response("require 'digest/md5'\n"),
  ],
  ['GET', /\/repository\/files\/[^/]+$/, () => json({ message: '404 File Not Found' }, 404)],
  [
    'POST',
    /\/repository\/files\/[^/]+$/,
    () => json({ file_path: 'docs/new.md', branch: 'release-notes' }, 201),
  ],
  [
    'PUT',
    /\/repository\/files\/[^/]+$/,
    () => json({ file_path: 'app/models/key.rb', branch: 'release-notes' }),
  ],
  ['GET', /\/repository\/tree$/, () => list('tree')],
  ['GET', /\/repository\/compare$/, () => json(fixture('compare'))],
  ['POST', /\/repository\/commits$/, () => json(fixture('commit'), 201)],
  ['GET', /\/repository\/branches$/, () => list('branch')],
  ['POST', /\/repository\/branches$/, () => json(fixture('branch'), 201)],
];

export type Recorded = {
  method: string;
  url: URL;
  headers: Headers;
  body: unknown;
  redirect?: string;
};

/** Stubs `fetch` with the recorded GitLab responses and records every request. */
export function installGitlab(override?: (request: Recorded) => Response | undefined) {
  const requests: Recorded[] = [];

  const transport = vi.fn((input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const recorded = {
      method,
      url,
      headers: new Headers(init.headers),
      body,
      redirect: init.redirect,
    };

    requests.push(recorded);

    const custom = override?.(recorded);

    if (custom) return Promise.resolve(custom);

    if (url.origin !== new URL(apiRoot).origin || !url.pathname.startsWith('/gitlab/api/v4/')) {
      return Promise.resolve(json({ message: 'off the GitLab API' }, 599));
    }

    const path = url.pathname.slice('/gitlab/api/v4'.length);
    const route = routes.find(([verb, pattern]) => verb === method && pattern.test(path));

    return Promise.resolve(route ? route[2]() : json({ message: '404 Not Found' }, 404));
  });

  vi.stubGlobal('fetch', transport);

  return { requests, transport };
}
