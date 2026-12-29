import { z } from 'zod';

import { defineAction } from '../define.js';
import { mergeRequestIid, mergeRequestLine, project, projectPath } from '../fields.js';
import { approvals } from '../resources.js';

export const approveMergeRequest = defineAction({
  slug: 'approveMergeRequest',
  label: { en: 'Approve merge request' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `approved GitLab merge request ${ref}`,
          'approved a GitLab merge request',
        )
      : `approved ${calls.length} GitLab merge requests`,
  description:
    'Approve a merge request. Pass the head commit SHA you reviewed, so the approval fails if newer commits were pushed.',
  input: z.object({
    project,
    mergeRequestIid,
    sha: z
      .string()
      .regex(/^[\da-f]{7,64}$/i)
      .meta({ description: 'The head commit SHA you reviewed.' }),
  }),
  output: approvals,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}/approve`,
      approvals,
      { method: 'POST', body: { sha: input.sha }, signal },
    ),
});
