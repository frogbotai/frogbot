import { z } from 'zod';

import { defineAction } from '../define.js';
import { mergeRequestIid, mergeRequestLine, project, projectPath } from '../fields.js';

export const unapproveMergeRequest = defineAction({
  slug: 'unapproveMergeRequest',
  label: { en: 'Remove merge request approval' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `removed approval from GitLab merge request ${ref}`,
          'removed a GitLab merge request approval',
        )
      : `removed ${calls.length} GitLab merge request approvals`,
  description: 'Remove the connection account’s approval from a merge request.',
  input: z.object({ project, mergeRequestIid }),
  output: z.object({ unapproved: z.literal(true) }),
  idempotent: true,
  async run({ client, input, signal }) {
    await client.request(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}/unapprove`,
      z.unknown(),
      { method: 'POST', signal },
    );

    return { unapproved: true as const };
  },
});
