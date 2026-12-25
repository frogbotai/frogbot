import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import type { FrogBotRequest } from 'frogbot';

import {
  createGitlabClient,
  GitlabError,
} from '../../../packages/pieces/piece-gitlab/src/client.js';
import { gitlabRoot } from '../../../packages/pieces/piece-gitlab/src/config.js';
import { defineGitlab } from '../../../packages/pieces/piece-gitlab/src/index.js';
import { baseUrl, installGitlab, json, projectPath } from './transport.js';

const auth = { accessToken: 'glpat-test' };
const gitlab = defineGitlab({ baseUrl })({ auth });
const req = {
  headers: new Headers(),
  user: null,
  frogbot: {
    connections: { resolvePieceCredential: () => Promise.resolve({ auth, key: auth }) },
  },
} as unknown as FrogBotRequest;

function client() {
  return createGitlabClient({ auth, root: gitlabRoot(baseUrl) });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitLab client', () => {
  it('sends the token and maps a request exactly, under the install path', async () => {
    const { requests } = installGitlab();

    await gitlab.createMergeRequest({
      input: {
        project: 'diaspora/diaspora-client',
        sourceBranch: 'release-notes',
        targetBranch: 'main',
        title: 'Add the release notes',
        labels: ['docs', 'ready'],
        reviewerIds: [4],
      },
      req,
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].redirect).toBe('manual');
    expect(requests[0].url.href).toBe(
      'https://gitlab.example.com/gitlab/api/v4/projects/diaspora%2Fdiaspora-client/merge_requests',
    );
    expect(requests[0].headers.get('authorization')).toBe('Bearer glpat-test');
    expect(requests[0].body).toEqual({
      source_branch: 'release-notes',
      target_branch: 'main',
      title: 'Add the release notes',
      labels: 'docs,ready',
      reviewer_ids: [4],
    });
  });

  it('encodes nested group, numeric project and file paths', async () => {
    const { requests } = installGitlab(() => json({ message: '404 Not Found' }, 404));

    await gitlab
      .getRawFile({ input: { project: 'group/sub group/app', filePath: 'src/a b/c#.ts' }, req })
      .catch(() => undefined);

    await gitlab.getProject({ input: { project: 3 }, req }).catch(() => undefined);

    expect(requests.map(({ url }) => url.pathname)).toEqual([
      '/gitlab/api/v4/projects/group%2Fsub%20group%2Fapp/repository/files/src%2Fa%20b%2Fc%23.ts/raw',
      '/gitlab/api/v4/projects/3',
    ]);
  });

  it('reads files whose names hold a percent sign that is not an escape', async () => {
    const { requests } = installGitlab(() => new Response('x'));

    await gitlab.getRawFile({ input: { project: 3, filePath: 'docs/100%.md' }, req });
    await gitlab.getRawFile({ input: { project: 3, filePath: 'a%zz.txt' }, req });

    expect(requests.map(({ url }) => url.pathname)).toEqual([
      '/gitlab/api/v4/projects/3/repository/files/docs%2F100%25.md/raw',
      '/gitlab/api/v4/projects/3/repository/files/a%25zz.txt/raw',
    ]);
  });

  it.each(['docs/日本語.md', 'emoji😀.md', 'café/naïve.md'])(
    'reads and commits the non-ASCII path %s',
    async (filePath) => {
      const { requests } = installGitlab((request) =>
        request.method === 'GET' && request.url.pathname.endsWith('/raw')
          ? new Response('x')
          : undefined,
      );

      const encoded = `/gitlab/api/v4/projects/3/repository/files/${encodeURIComponent(filePath)}`;

      await gitlab.getRawFile({ input: { project: 3, filePath }, req });

      await expect(
        gitlab.createOrUpdateFile({
          input: { project: 3, filePath, branch: 'main', content: 'x', commitMessage: 'Add' },
          req,
        }),
      ).resolves.toMatchObject({ created: true });

      expect(requests.map(({ method, url }) => `${method} ${url.pathname}`)).toEqual([
        `GET ${encoded}/raw`,
        `GET ${encoded}`,
        `POST ${encoded}`,
      ]);
    },
  );

  it.each(['/projects/%00', '/projects/%1f', '/projects/%7f', '/projects/%5c..'])(
    'refuses the escaped control or backslash in %s',
    async (path) => {
      const { transport } = installGitlab();

      await expect(client().request(path, {} as never)).rejects.toThrow(
        'URL must target the GitLab API.',
      );
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each([
    'https://evil.example/projects',
    '//evil.example/projects',
    'projects',
    '/../../other',
    '/projects/../../../other',
    '/%2e%2e/%2e%2e/other',
    '/projects/%252e%252e/%252e%252e/%252e%252e',
    '/projects/%25252e%25252e/%25252e%25252e/user',
    '/projects/x%25252F..%25252F..%25252Fuser',
    '/projects\\..\\..',
    '/projects?private_token=x',
    '/projects#x',
  ])('refuses the path %s', async (path) => {
    const { transport } = installGitlab();

    await expect(client().request(path, {} as never)).rejects.toThrow(
      'URL must target the GitLab API.',
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it('refuses a project or file path that walks out of the API', async () => {
    const { transport } = installGitlab();

    await expect(gitlab.getProject({ input: { project: '..' }, req })).rejects.toThrow(
      'URL must target the GitLab API.',
    );
    await expect(
      gitlab.getRawFile({ input: { project: 3, filePath: '../../../../user' }, req }),
    ).rejects.toThrow('URL must target the GitLab API.');
    expect(transport).not.toHaveBeenCalled();
  });

  it('keeps custom API calls on the install path', async () => {
    const { requests } = installGitlab();

    await expect(
      gitlab.customApiCall({ input: { method: 'GET', path: '/../../other' }, req }),
    ).rejects.toThrow(/relative to the GitLab API/);

    const authorize = client().authorize;

    expect(() =>
      authorize(new URL('https://gitlab.example.com/other/api/v4/user'), new Headers()),
    ).toThrow('URL must target the GitLab API.');
    expect(() =>
      authorize(new URL('https://evil.example/gitlab/api/v4/user'), new Headers()),
    ).toThrow('URL must target the GitLab API.');
    expect(requests).toHaveLength(0);
  });

  it('refuses a redirect instead of following it', async () => {
    const { requests } = installGitlab(
      () => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }),
    );

    await expect(gitlab.getProject({ input: { project: 3 }, req })).rejects.toThrow(
      'GitLab API redirects are not allowed.',
    );
    expect(requests).toHaveLength(1);
    expect(requests[0].redirect).toBe('manual');
  });

  it("returns GitLab's status and message as the action's error", async () => {
    installGitlab(({ method }) =>
      method === 'POST'
        ? json({ message: { title: ["can't be blank"] } }, 400)
        : json({ message: '404 Project Not Found' }, 404),
    );

    await expect(gitlab.getProject({ input: { project: 3 }, req })).rejects.toThrow(
      'GitLab request failed (404): 404 Project Not Found',
    );
    await expect(gitlab.createIssue({ input: { project: 3, title: 'x' }, req })).rejects.toThrow(
      `GitLab request failed (400): {"title":["can't be blank"]}`,
    );

    const error = await client()
      .request('/projects/3', {} as never)
      .catch((value: unknown) => value);

    expect(error).toBeInstanceOf(GitlabError);
    expect((error as GitlabError).status).toBe(404);
  });

  it('reads the next page from x-next-page', async () => {
    installGitlab(() => json([], 200, { 'x-next-page': '2' }));

    await expect(
      gitlab.listMergeRequests({ input: { project: 3, page: 1, perPage: 50 }, req }),
    ).resolves.toEqual({ items: [], nextPage: 2 });
  });

  it("anchors a line comment to the merge request's latest diff when no SHAs are given", async () => {
    const { requests } = installGitlab();

    await gitlab.createDiffDiscussion({
      input: { project: 3, mergeRequestIid: 7, body: 'Typo', newPath: 'README.md', newLine: 4 },
      req,
    });

    expect(requests.map(({ method, url }) => `${method} ${url.pathname}`)).toEqual([
      'GET /gitlab/api/v4/projects/3/merge_requests/7',
      'POST /gitlab/api/v4/projects/3/merge_requests/7/discussions',
    ]);
    expect(requests[1].body).toEqual({
      body: 'Typo',
      position: {
        position_type: 'text',
        base_sha: 'c380d3acebd181f13629a25d2e2acca46ffe1e00',
        start_sha: 'c380d3acebd181f13629a25d2e2acca46ffe1e00',
        head_sha: '8888888888888888888888888888888888888888',
        new_path: 'README.md',
        old_path: 'README.md',
        new_line: 4,
      },
    });

    await expect(
      gitlab.createDiffDiscussion({
        input: { project: 3, mergeRequestIid: 7, body: 'Typo', newPath: 'README.md' },
        req,
      }),
    ).rejects.toThrow('Give newLine, oldLine, or both.');
  });

  it('updates a file that exists and creates one that does not', async () => {
    const { requests } = installGitlab();

    await expect(
      gitlab.createOrUpdateFile({
        input: {
          project: 3,
          filePath: 'app/models/key.rb',
          branch: 'release-notes',
          startBranch: 'main',
          content: 'x',
          commitMessage: 'Edit',
        },
        req,
      }),
    ).resolves.toEqual({ file_path: 'app/models/key.rb', branch: 'release-notes', created: false });

    expect(requests.map(({ method, url }) => `${method} ${url.search}`)).toEqual([
      'GET ?ref=main',
      'PUT ',
    ]);
  });

  it('stops the GitLab request when the run stops', async () => {
    const { transport } = installGitlab();
    const controller = new AbortController();

    await gitlab.getProject({
      input: { project: projectPath },
      req: { ...req, signal: controller.signal },
    });

    controller.abort();

    expect(transport.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('keeps the end of a long job log', async () => {
    installGitlab(() => new Response(`${'a'.repeat(5000)}FAILED`));

    await expect(
      gitlab.getJobLog({ input: { project: 3, jobId: 7, maxCharacters: 1000 }, req }),
    ).resolves.toEqual({ log: `${'a'.repeat(994)}FAILED`, truncated: true });
  });
});
