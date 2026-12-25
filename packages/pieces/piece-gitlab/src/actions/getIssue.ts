import { z } from 'zod';

import { defineAction } from '../define.js';
import { issueIid, issueLine, project, projectPath } from '../fields.js';
import { issue } from '../resources.js';

export const getIssue = defineAction({
  slug: 'getIssue',
  label: { en: 'Get issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? issueLine(calls[0].input, (ref) => `got GitLab issue ${ref}`, 'got a GitLab issue')
      : `got ${calls.length} GitLab issues`,
  description: 'Get an issue by its #number.',
  input: z.object({ project, issueIid }),
  output: issue,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/issues/${input.issueIid}`, issue, { signal }),
});
