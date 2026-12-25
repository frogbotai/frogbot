import { z } from 'zod';

import { defineAction } from '../define.js';
import { mergeRequestIid, mergeRequestLine, project, projectPath } from '../fields.js';
import { mergeRequest } from '../resources.js';

export const getMergeRequest = defineAction({
  slug: 'getMergeRequest',
  label: { en: 'Get merge request' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `got GitLab merge request ${ref}`,
          'got a GitLab merge request',
        )
      : `got ${calls.length} GitLab merge requests`,
  description: 'Get a merge request by its !number, with its diff refs and merge status.',
  input: z.object({ project, mergeRequestIid }),
  output: mergeRequest,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}`,
      mergeRequest,
      { signal },
    ),
});
