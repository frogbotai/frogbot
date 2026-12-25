import { z } from 'zod';

import { defineAction } from '../define.js';
import { issueIid, issueLine, project, projectPath } from '../fields.js';
import { note } from '../resources.js';

export const createIssueComment = defineAction({
  slug: 'createIssueComment',
  label: { en: 'Comment on issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? issueLine(
          calls[0].input,
          (ref) => `commented on GitLab issue ${ref}`,
          'commented on a GitLab issue',
        )
      : `added ${calls.length} GitLab issue comments`,
  description: 'Add a comment to an issue.',
  input: z.object({ project, issueIid, body: z.string().min(1) }),
  output: note,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/issues/${input.issueIid}/notes`, note, {
      method: 'POST',
      body: { body: input.body },
      signal,
    }),
});
