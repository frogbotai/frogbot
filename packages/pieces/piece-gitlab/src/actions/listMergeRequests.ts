import { z } from 'zod';

import { defineAction } from '../define.js';
import { pageFields, pageOutput, pageQuery, project, projectLine, projectPath } from '../fields.js';
import { mergeRequest } from '../resources.js';

const output = pageOutput(mergeRequest);

export const listMergeRequests = defineAction({
  slug: 'listMergeRequests',
  label: { en: 'List merge requests' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `listed GitLab merge requests in ${name}`,
          'listed GitLab merge requests',
        )
      : `listed GitLab merge requests ${calls.length} times`,
  description: 'List a project’s merge requests, newest first.',
  input: z.object({
    project,
    state: z.enum(['opened', 'closed', 'locked', 'merged', 'all']).optional(),
    search: z.string().optional(),
    labels: z.array(z.string()).optional(),
    authorUsername: z.string().optional(),
    reviewerUsername: z.string().optional(),
    sourceBranch: z.string().optional(),
    targetBranch: z.string().optional(),
    ...pageFields,
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${projectPath(input.project)}/merge_requests`, mergeRequest, {
      query: {
        state: input.state,
        search: input.search,
        labels: input.labels?.join(','),
        author_username: input.authorUsername,
        reviewer_username: input.reviewerUsername,
        source_branch: input.sourceBranch,
        target_branch: input.targetBranch,
        ...pageQuery(input),
      },
      signal,
    }),
});
