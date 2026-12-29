import { z } from 'zod';

import { defineAction } from '../define.js';
import { mergeRequestIid, mergeRequestLine, project, projectPath } from '../fields.js';
import { note } from '../resources.js';

export const createMergeRequestComment = defineAction({
  slug: 'createMergeRequestComment',
  label: { en: 'Comment on merge request' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `commented on GitLab merge request ${ref}`,
          'commented on a GitLab merge request',
        )
      : `added ${calls.length} GitLab merge request comments`,
  description:
    'Add a comment to a merge request’s overview. Use createDiffDiscussion to comment on a line.',
  input: z.object({ project, mergeRequestIid, body: z.string().min(1) }),
  output: note,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}/notes`,
      note,
      { method: 'POST', body: { body: input.body }, signal },
    ),
});
