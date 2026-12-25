import { bare } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectPath } from '../fields.js';
import { branch } from '../resources.js';

export const createBranch = defineAction({
  slug: 'createBranch',
  label: { en: 'Create branch' },
  summary: ({ calls }) =>
    calls.length === 1
      ? bare(
          calls[0].input.branch,
          (name) => `created GitLab branch ${name}`,
          'created a GitLab branch',
        )
      : `created ${calls.length} GitLab branches`,
  description: 'Create a branch from another branch, a tag or a commit SHA.',
  input: z.object({ project, branch: z.string().min(1), ref: z.string().min(1) }),
  output: branch,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/repository/branches`, branch, {
      method: 'POST',
      body: { branch: input.branch, ref: input.ref },
      signal,
    }),
});
