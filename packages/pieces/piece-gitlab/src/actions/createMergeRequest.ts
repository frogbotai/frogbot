import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectPath } from '../fields.js';
import { mergeRequest } from '../resources.js';

export const createMergeRequest = defineAction({
  slug: 'createMergeRequest',
  label: { en: 'Create merge request' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `opened GitLab merge request ${title}`,
          'opened a GitLab merge request',
        )
      : `opened ${calls.length} GitLab merge requests`,
  description: 'Open a merge request from a source branch into a target branch.',
  input: z.object({
    project,
    sourceBranch: z.string().min(1),
    targetBranch: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    labels: z.array(z.string()).optional(),
    assigneeIds: z.array(z.number().int().positive()).optional(),
    reviewerIds: z.array(z.number().int().positive()).optional(),
    removeSourceBranch: z.boolean().optional(),
    squash: z.boolean().optional(),
  }),
  output: mergeRequest,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/merge_requests`, mergeRequest, {
      method: 'POST',
      body: {
        source_branch: input.sourceBranch,
        target_branch: input.targetBranch,
        title: input.title,
        description: input.description,
        labels: input.labels?.join(','),
        assignee_ids: input.assigneeIds,
        reviewer_ids: input.reviewerIds,
        remove_source_branch: input.removeSourceBranch,
        squash: input.squash,
      },
      signal,
    }),
});
