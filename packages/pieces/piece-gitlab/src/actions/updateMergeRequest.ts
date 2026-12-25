import { z } from 'zod';

import { defineAction } from '../define.js';
import { mergeRequestIid, mergeRequestLine, project, projectPath } from '../fields.js';
import { mergeRequest } from '../resources.js';

export const updateMergeRequest = defineAction({
  slug: 'updateMergeRequest',
  label: { en: 'Update merge request' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `updated GitLab merge request ${ref}`,
          'updated a GitLab merge request',
        )
      : `updated ${calls.length} GitLab merge requests`,
  description:
    'Change a merge request’s title, description, branches, labels, assignees or reviewers, or close or reopen it.',
  input: z.object({
    project,
    mergeRequestIid,
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    targetBranch: z.string().min(1).optional(),
    stateEvent: z.enum(['close', 'reopen']).optional(),
    labels: z.array(z.string()).optional(),
    addLabels: z.array(z.string()).optional(),
    removeLabels: z.array(z.string()).optional(),
    assigneeIds: z.array(z.number().int().positive()).optional(),
    reviewerIds: z.array(z.number().int().positive()).optional(),
  }),
  output: mergeRequest,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}`,
      mergeRequest,
      {
        method: 'PUT',
        body: {
          title: input.title,
          description: input.description,
          target_branch: input.targetBranch,
          state_event: input.stateEvent,
          labels: input.labels?.join(','),
          add_labels: input.addLabels?.join(','),
          remove_labels: input.removeLabels?.join(','),
          assignee_ids: input.assigneeIds,
          reviewer_ids: input.reviewerIds,
        },
        signal,
      },
    ),
});
