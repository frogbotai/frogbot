import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../packages/frogbot/src/exports/pieces.js'));

import type { FrogBotRequest } from 'frogbot';

import { defineGitlab } from '../../packages/pieces/piece-gitlab/src/index.js';
import { describeLive } from './live.js';

describeLive('GitLab piece (live)', { keys: ['GITLAB_TOKEN', 'GITLAB_TEST_PROJECT'] }, () => {
  const auth = { accessToken: process.env.GITLAB_TOKEN ?? '' };
  const project = process.env.GITLAB_TEST_PROJECT ?? '';
  let gitlab: ReturnType<ReturnType<typeof defineGitlab>>;
  const req = {
    headers: new Headers(),
    user: null,
    frogbot: {
      connections: { resolvePieceCredential: () => Promise.resolve({ auth, key: auth }) },
    },
  } as unknown as FrogBotRequest;

  let openIssue: number | undefined;

  beforeAll(() => {
    gitlab = defineGitlab({ baseUrl: process.env.GITLAB_BASE_URL || undefined })({ auth });
  });

  afterAll(async () => {
    if (openIssue === undefined) return;

    await gitlab.updateIssue({ input: { project, issueIid: openIssue, stateEvent: 'close' }, req });
  });

  it('reads the project, its merge requests, pipelines and jobs', async () => {
    const found = await gitlab.getProject({ input: { project }, req });

    expect(found.id).toBeGreaterThan(0);

    const mergeRequests = await gitlab.listMergeRequests({ input: { project, perPage: 5 }, req });
    const pipelines = await gitlab.listPipelines({ input: { project, perPage: 1 }, req });
    const jobs = await Promise.all(
      pipelines.items.map((pipeline: { id: number }) =>
        gitlab.listPipelineJobs({ input: { project, pipelineId: pipeline.id }, req }),
      ),
    );

    expect(Array.isArray(mergeRequests.items)).toBe(true);
    expect(jobs.every((page) => Array.isArray(page.items))).toBe(true);
  });

  it('creates and closes an issue', async () => {
    const issue = await gitlab.createIssue({
      input: { project, title: `FrogBot live test ${new Date().toISOString()}` },
      req,
    });

    openIssue = issue.iid;

    expect(issue.state).toBe('opened');

    const closed = await gitlab.updateIssue({
      input: { project, issueIid: issue.iid, stateEvent: 'close' },
      req,
    });

    openIssue = undefined;

    expect(closed.state).toBe('closed');
  });
});
