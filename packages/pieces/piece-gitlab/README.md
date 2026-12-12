# `@frogbotai/piece-gitlab`

Review merge requests, comment on diff lines, manage issues, read and rerun pipelines, commit files, and react to GitLab events, on gitlab.com or a self-managed GitLab. Mention the bot in a merge request or issue comment to chat with an agent.

## Usage

```ts
import { createGitlab, defineGitlab } from '@frogbotai/piece-gitlab';

export const gitlab = createGitlab({ auth: { accessToken: process.env.GITLAB_TOKEN! } });

export const gitlabInternal = defineGitlab({
  baseUrl: 'https://gitlab.example.com',
  slug: 'gitlab-internal',
})({ auth: { accessToken: process.env.GITLAB_INTERNAL_TOKEN! } });
```

Use a personal, project or group access token with the `api` scope, or factory `oauth: { clientId, clientSecret }` with `connections: [{ piece: gitlab, oauth: true }]` for **Sign in with GitLab**. Every request stays under `<baseUrl>/api/v4` and redirects are refused. See [the GitLab docs page](https://frogbot.ai/docs/pieces/gitlab).

## Actions

Written for agents that review and ship code, not ported one to one: Activepieces' GitLab piece has about 120 actions (groups, labels, users, time tracking and more), and anything here doesn't cover is one `customApiCall` away.

| Area           | Native actions                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projects       | `getProject`, `searchProjects`                                                                                                                                                                                      |
| Merge requests | `listMergeRequests`, `getMergeRequest`, `createMergeRequest`, `updateMergeRequest`, `createMergeRequestComment`, `approveMergeRequest`, `unapproveMergeRequest`, `listMergeRequestDiffs`, `listMergeRequestCommits` |
| Discussions    | `listDiscussions`, `getDiscussion`, `createDiffDiscussion`, `replyToDiscussion`, `resolveDiscussion`                                                                                                                |
| Issues         | `listIssues`, `getIssue`, `createIssue`, `updateIssue`, `createIssueComment`                                                                                                                                        |
| Pipelines      | `listPipelines`, `getPipeline`, `listPipelineJobs`, `getJobLog`, `retryPipeline`, `retryJob`, `playJob`, `cancelJob`, `setCommitStatus`                                                                             |
| Repository     | `getFile`, `getRawFile`, `listRepositoryTree`, `compareRefs`, `createOrUpdateFile`, `createCommit`, `listBranches`, `createBranch`                                                                                  |
| Any endpoint   | `customApiCall`, under `<baseUrl>/api/v4`                                                                                                                                                                           |

## Triggers

| Native trigger         | Type      | Notes                                       |
| ---------------------- | --------- | ------------------------------------------- |
| `mergeRequestActivity` | `webhook` | Project webhook; optional `actions` filter. |
| `commentCreated`       | `webhook` | New comments on merge requests and issues.  |
| `pipelineFinished`     | `webhook` | Optional `ref` filter.                      |

Each trigger adds a project webhook with its own secret token and removes it when disabled. `commentCreated` leaves out internal notes and comments on confidential issues.

## Channel

Add the instance to an agent's `channels`, with `webhookSecret` or `webhookSigningToken` and, ideally, `botUsername` and `botUserId`. A mention in a merge request or issue comment starts a chat in that discussion, and the agent replies there. Questions and approvals are answered with `/answer` and `/dismiss` replies; `/approve` is a GitLab quick action and is never read or offered. Every line of the agent's replies that starts with `/` is escaped, code included, so a reply never runs a quick action. The channel reads no `GITLAB_*` environment variables and sends every call through the pinned client.
