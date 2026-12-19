import {
  definePiece,
  type PieceOAuthAccount,
  type PieceOAuthRecipe,
  type PieceWebhook,
} from 'frogbot/pieces';
import { z } from 'zod';

import { approveMergeRequest } from './actions/approveMergeRequest.js';
import { cancelJob } from './actions/cancelJob.js';
import { compareRefs } from './actions/compareRefs.js';
import { createBranch } from './actions/createBranch.js';
import { createCommit } from './actions/createCommit.js';
import { createDiffDiscussion } from './actions/createDiffDiscussion.js';
import { createIssue } from './actions/createIssue.js';
import { createIssueComment } from './actions/createIssueComment.js';
import { createMergeRequest } from './actions/createMergeRequest.js';
import { createMergeRequestComment } from './actions/createMergeRequestComment.js';
import { createOrUpdateFile } from './actions/createOrUpdateFile.js';
import { customApiCall } from './actions/customApiCall.js';
import { getDiscussion } from './actions/getDiscussion.js';
import { getFile } from './actions/getFile.js';
import { getIssue } from './actions/getIssue.js';
import { getJobLog } from './actions/getJobLog.js';
import { getMergeRequest } from './actions/getMergeRequest.js';
import { getPipeline } from './actions/getPipeline.js';
import { getProject } from './actions/getProject.js';
import { getRawFile } from './actions/getRawFile.js';
import { listBranches } from './actions/listBranches.js';
import { listDiscussions } from './actions/listDiscussions.js';
import { listIssues } from './actions/listIssues.js';
import { listMergeRequestCommits } from './actions/listMergeRequestCommits.js';
import { listMergeRequestDiffs } from './actions/listMergeRequestDiffs.js';
import { listMergeRequests } from './actions/listMergeRequests.js';
import { listPipelineJobs } from './actions/listPipelineJobs.js';
import { listPipelines } from './actions/listPipelines.js';
import { listRepositoryTree } from './actions/listRepositoryTree.js';
import { playJob } from './actions/playJob.js';
import { replyToDiscussion } from './actions/replyToDiscussion.js';
import { resolveDiscussion } from './actions/resolveDiscussion.js';
import { retryJob } from './actions/retryJob.js';
import { retryPipeline } from './actions/retryPipeline.js';
import { searchProjects } from './actions/searchProjects.js';
import { setCommitStatus } from './actions/setCommitStatus.js';
import { unapproveMergeRequest } from './actions/unapproveMergeRequest.js';
import { updateIssue } from './actions/updateIssue.js';
import { updateMergeRequest } from './actions/updateMergeRequest.js';
import { gitlabChannel } from './channel.js';
import { createGitlabClient, type GitlabClient } from './client.js';
import {
  type GitlabAuth,
  gitlabAuth,
  type GitlabOptions,
  gitlabOptions,
  gitlabRoot,
  gitlabScopes,
  type GitlabSettings,
} from './config.js';
import { commentCreated, mergeRequestActivity, pipelineFinished } from './triggers.js';
import { parseGitlabWebhook, verifyGitlabWebhook } from './webhook.js';

const gitlabWebhook = {
  verify: verifyGitlabWebhook,
  parse: ({ req }) => parseGitlabWebhook(req),
} satisfies PieceWebhook<GitlabOptions>;

/**
 * The GitLab piece for one GitLab install: gitlab.com (the default) or a self-managed address,
 * which may sit under a path such as `https://example.com/gitlab`. Define one per install, each
 * with its own `slug`, to connect several side by side.
 */
export function defineGitlab({ baseUrl, slug = 'gitlab' }: GitlabSettings = {}) {
  const root = gitlabRoot(baseUrl);
  const href = root.href.replace(/\/+$/, '');

  const oauth = {
    authorizationUrl: `${href}/oauth/authorize`,
    tokenUrl: `${href}/oauth/token`,
    pkce: true,
    scopes: { catalog: gitlabScopes, defaults: ['api'], required: ['read_user'] },
    toAuth({ tokens }) {
      if (!tokens.access_token?.trim()) {
        throw new Error('GitLab OAuth did not return an access token.');
      }

      return { accessToken: tokens.access_token };
    },
    async account({ client }) {
      const user = await client.request(
        '/user',
        z.looseObject({
          id: z.number().int(),
          username: z.string().min(1),
          name: z.string().nullish(),
          email: z.string().nullish(),
        }),
      );

      const email = z.email().safeParse(user.email?.trim());

      return {
        id: String(user.id),
        label: user.name?.trim() || user.username,
        ...(email.success ? { email: email.data } : {}),
      };
    },
  } satisfies PieceOAuthRecipe<
    GitlabAuth,
    GitlabClient,
    PieceOAuthAccount,
    keyof typeof gitlabScopes
  >;

  return definePiece({
    slug,
    label: 'GitLab',
    icon: 'brand-git-lab',
    admin: {
      description: 'Review merge requests, manage issues, run pipelines and commit code on GitLab',
      group: 'Developer Tools',
    },
    auth: gitlabAuth,
    options: gitlabOptions,
    oauth,
    client: ({ auth }) => createGitlabClient({ auth, root }),
    webhook: gitlabWebhook,
    channel: gitlabChannel({ root, slug }),
    actions: [
      getProject,
      searchProjects,
      listMergeRequests,
      getMergeRequest,
      createMergeRequest,
      updateMergeRequest,
      createMergeRequestComment,
      approveMergeRequest,
      unapproveMergeRequest,
      listMergeRequestDiffs,
      listMergeRequestCommits,
      listDiscussions,
      getDiscussion,
      createDiffDiscussion,
      replyToDiscussion,
      resolveDiscussion,
      listIssues,
      getIssue,
      createIssue,
      updateIssue,
      createIssueComment,
      listPipelines,
      getPipeline,
      listPipelineJobs,
      getJobLog,
      retryPipeline,
      retryJob,
      playJob,
      cancelJob,
      setCommitStatus,
      getFile,
      getRawFile,
      listRepositoryTree,
      compareRefs,
      createOrUpdateFile,
      createCommit,
      listBranches,
      createBranch,
      customApiCall,
    ],
    triggers: [mergeRequestActivity, commentCreated, pipelineFinished],
  });
}

export const createGitlab = defineGitlab();

export { GitlabError } from './client.js';
export { gitlabScopes, type GitlabSettings } from './config.js';
