import { z } from 'zod';

import { defineAction } from '../define.js';
import {
  discussionId,
  mergeRequestIid,
  mergeRequestLine,
  project,
  projectPath,
} from '../fields.js';
import { discussion } from '../resources.js';

export const resolveDiscussion = defineAction({
  slug: 'resolveDiscussion',
  label: { en: 'Resolve discussion' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) =>
            calls[0].input.resolved === false
              ? `reopened a GitLab discussion on ${ref}`
              : `resolved a GitLab discussion on ${ref}`,
          'changed a GitLab discussion',
        )
      : `changed ${calls.length} GitLab discussions`,
  description: 'Resolve a merge request discussion, or reopen it with resolved set to false.',
  input: z.object({ project, mergeRequestIid, discussionId, resolved: z.boolean().default(true) }),
  output: discussion,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}/discussions/${input.discussionId}`,
      discussion,
      { method: 'PUT', query: { resolved: input.resolved }, signal },
    ),
});
