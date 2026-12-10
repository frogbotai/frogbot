import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  'frogbot/pieces/test',
  () => import('../../../packages/frogbot/src/exports/pieces-test.js'),
);

import type { FrogBotRequest } from 'frogbot';
import { pieceConformance } from 'frogbot/pieces/test';

import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createGitlabClient } from '../../../packages/pieces/piece-gitlab/src/client.js';
import { gitlabRoot } from '../../../packages/pieces/piece-gitlab/src/config.js';
import { createGitlab, defineGitlab } from '../../../packages/pieces/piece-gitlab/src/index.js';
import { baseUrl, fixture, installGitlab, projectPath } from './transport.js';

const auth = { accessToken: 'glpat-test' };
const project = projectPath;
const sha = 'a91957a858320c0e17f3a0eca7cfacbff50ea29a';
const discussionId = '6a9c1750b37d513a43987b574953fceb50b03ce7';

function page(name: string) {
  return { items: [fixture(name)], nextPage: null };
}

function oauthRecipe(factory: Parameters<typeof pieceFactoryDefinition>[0]) {
  const { oauth } = pieceFactoryDefinition(factory);

  if (!oauth || !('tokenUrl' in oauth) || !oauth.tokenUrl || !oauth.toAuth || !oauth.account) {
    throw new Error('No OAuth recipe.');
  }

  return { ...oauth, toAuth: oauth.toAuth, account: oauth.account };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('@frogbotai/piece-gitlab', () => {
  it('passes conformance against recorded GitLab responses on a subpath install', async () => {
    installGitlab();

    const file = fixture<Record<string, unknown>>('file');

    await expect(
      pieceConformance(defineGitlab({ baseUrl }), {
        factoryOptions: { auth },
        oauth: true,
        triggers: [
          { slug: 'mergeRequestActivity', type: 'webhook' },
          { slug: 'commentCreated', type: 'webhook' },
          { slug: 'pipelineFinished', type: 'webhook' },
        ],
        actions: [
          { slug: 'getProject', input: { project }, expect: { result: fixture('project') } },
          {
            slug: 'searchProjects',
            input: { search: 'diaspora' },
            expect: { result: page('project') },
          },
          {
            slug: 'listMergeRequests',
            input: { project, state: 'opened' },
            expect: { result: page('merge-request') },
          },
          {
            slug: 'getMergeRequest',
            input: { project, mergeRequestIid: 7 },
            expect: { result: fixture('merge-request') },
          },
          {
            slug: 'createMergeRequest',
            input: {
              project,
              sourceBranch: 'release-notes',
              targetBranch: 'main',
              title: 'Add the release notes',
            },
            expect: { result: fixture('merge-request') },
          },
          {
            slug: 'updateMergeRequest',
            input: { project, mergeRequestIid: 7, addLabels: ['ready'] },
            expect: { result: fixture('merge-request') },
          },
          {
            slug: 'createMergeRequestComment',
            input: { project, mergeRequestIid: 7, body: 'closed' },
            expect: { result: fixture('note') },
          },
          {
            slug: 'approveMergeRequest',
            input: { project, mergeRequestIid: 7, sha },
            expect: { result: fixture('approvals') },
          },
          {
            slug: 'unapproveMergeRequest',
            input: { project, mergeRequestIid: 7 },
            expect: { result: { unapproved: true } },
          },
          {
            slug: 'listMergeRequestDiffs',
            input: { project, mergeRequestIid: 7 },
            expect: { result: page('diff') },
          },
          {
            slug: 'listMergeRequestCommits',
            input: { project, mergeRequestIid: 7 },
            expect: { result: page('commit') },
          },
          {
            slug: 'listDiscussions',
            input: { project, iid: 7 },
            expect: { result: page('discussion') },
          },
          {
            slug: 'getDiscussion',
            input: { project, iid: 7, discussionId },
            expect: { result: fixture('discussion') },
          },
          {
            slug: 'createDiffDiscussion',
            input: { project, mergeRequestIid: 7, body: 'Typo', newPath: 'README.md', newLine: 1 },
            expect: { result: fixture('discussion') },
          },
          {
            slug: 'replyToDiscussion',
            input: { project, on: 'issue', iid: 12, discussionId, body: 'closed' },
            expect: { result: fixture('note') },
          },
          {
            slug: 'resolveDiscussion',
            input: { project, mergeRequestIid: 7, discussionId },
            expect: { result: fixture('discussion') },
          },
          {
            slug: 'listIssues',
            input: { project, labels: ['bug'] },
            expect: { result: page('issue') },
          },
          {
            slug: 'getIssue',
            input: { project, issueIid: 12 },
            expect: { result: fixture('issue') },
          },
          {
            slug: 'createIssue',
            input: { project, title: 'Broken build' },
            expect: { result: fixture('issue') },
          },
          {
            slug: 'updateIssue',
            input: { project, issueIid: 12, stateEvent: 'close' },
            expect: { result: fixture('issue') },
          },
          {
            slug: 'createIssueComment',
            input: { project, issueIid: 12, body: 'closed' },
            expect: { result: fixture('note') },
          },
          {
            slug: 'listPipelines',
            input: { project, ref: 'main' },
            expect: { result: page('pipeline') },
          },
          {
            slug: 'getPipeline',
            input: { project, pipelineId: 46 },
            expect: { result: fixture('pipeline') },
          },
          {
            slug: 'listPipelineJobs',
            input: { project, pipelineId: 46, scope: ['failed'] },
            expect: { result: page('job') },
          },
          {
            slug: 'getJobLog',
            input: { project, jobId: 7 },
            expect: {
              result: {
                log: 'Running with gitlab-runner\nJob failed: exit code 1\n',
                truncated: false,
              },
            },
          },
          {
            slug: 'retryPipeline',
            input: { project, pipelineId: 46 },
            expect: { result: fixture('pipeline') },
          },
          { slug: 'retryJob', input: { project, jobId: 7 }, expect: { result: fixture('job') } },
          { slug: 'playJob', input: { project, jobId: 7 }, expect: { result: fixture('job') } },
          { slug: 'cancelJob', input: { project, jobId: 7 }, expect: { result: fixture('job') } },
          {
            slug: 'setCommitStatus',
            input: {
              project,
              sha,
              state: 'success',
              targetUrl: 'https://ci.example.com/builds/93',
            },
            expect: { result: fixture('commit-status') },
          },
          {
            slug: 'getFile',
            input: { project, filePath: 'app/models/key.rb', ref: 'main' },
            expect: { result: { ...file, encoding: 'text', content: "require 'digest/md5'\n" } },
          },
          {
            slug: 'getRawFile',
            input: { project, filePath: 'app/models/key.rb' },
            expect: { result: { content: "require 'digest/md5'\n" } },
          },
          {
            slug: 'listRepositoryTree',
            input: { project, path: 'files' },
            expect: { result: page('tree') },
          },
          {
            slug: 'compareRefs',
            input: { project, from: 'main', to: 'release-notes' },
            expect: { result: fixture('compare') },
          },
          {
            slug: 'createOrUpdateFile',
            input: {
              project,
              filePath: 'docs/new.md',
              branch: 'release-notes',
              content: '# New',
              commitMessage: 'Add docs',
            },
            expect: {
              result: { file_path: 'docs/new.md', branch: 'release-notes', created: true },
            },
          },
          {
            slug: 'createCommit',
            input: {
              project,
              branch: 'release-notes',
              commitMessage: 'Replace sanitize with escape once',
              actions: [{ action: 'update', filePath: 'README.md', content: 'README' }],
            },
            expect: { result: fixture('commit') },
          },
          {
            slug: 'listBranches',
            input: { project, search: 'release' },
            expect: { result: page('branch') },
          },
          {
            slug: 'createBranch',
            input: { project, branch: 'release-notes', ref: 'main' },
            expect: { result: fixture('branch') },
          },
          {
            slug: 'customApiCall',
            input: { method: 'GET', path: '/user' },
            expect: {
              result: {
                status: 200,
                headers: { 'content-type': 'application/json' },
                body: fixture('user'),
              },
            },
          },
        ],
      }),
    ).resolves.toBeUndefined();
  });

  it('builds OAuth URLs from the install root and maps the stored token and account', async () => {
    installGitlab();

    const oauth = oauthRecipe(defineGitlab({ baseUrl: `${baseUrl}/` }));

    expect(oauth.authorizationUrl).toBe('https://gitlab.example.com/gitlab/oauth/authorize');
    expect(oauth.tokenUrl).toBe('https://gitlab.example.com/gitlab/oauth/token');
    expect(oauth.scopes).toMatchObject({ defaults: ['api'], required: ['read_user'] });
    expect(oauth.toAuth({ tokens: { access_token: 'oauth-token' } })).toEqual({
      accessToken: 'oauth-token',
    });
    expect(() => oauth.toAuth({ tokens: {} })).toThrow('did not return an access token');

    const client = createGitlabClient({ auth, root: gitlabRoot(baseUrl) });

    await expect(oauth.account({ client, tokens: {}, req: {} as FrogBotRequest })).resolves.toEqual(
      {
        id: '1',
        label: 'Raymond Smith',
        email: 'raymond@example.com',
      },
    );

    expect(pieceFactoryDefinition(createGitlab).oauth).toMatchObject({
      authorizationUrl: 'https://gitlab.com/oauth/authorize',
      tokenUrl: 'https://gitlab.com/oauth/token',
    });
  });

  it('gives each install its own slug', () => {
    expect(pieceFactoryDefinition(createGitlab).slug).toBe('gitlab');
    expect(pieceFactoryDefinition(defineGitlab({ baseUrl, slug: 'gitlab-internal' })).slug).toBe(
      'gitlab-internal',
    );
  });

  it.each([
    'http://gitlab.example.com',
    'https://user:pass@gitlab.example.com',
    'https://token@gitlab.example.com',
    'https://:@gitlab.example.com',
    'https://gitlab.example.com/?a=1',
    'https://gitlab.example.com/#top',
    'https://gitlab.example.com/gitlab/../other',
    'https://gitlab.example.com/gitlab/%2e%2e/other',
    'https://gitlab.example.com/a\\b',
    'gitlab.example.com',
    'file:///etc/passwd',
  ])('refuses the baseUrl %s', (value) => {
    expect(() => defineGitlab({ baseUrl: value })).toThrow(/GitLab baseUrl/);
  });
});
