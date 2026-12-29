import { z } from 'zod';

import { defineAction } from '../define.js';
import { pageFields, pageOutput, pageQuery, project, projectLine, projectPath } from '../fields.js';
import { branch } from '../resources.js';

const output = pageOutput(branch);

export const listBranches = defineAction({
  slug: 'listBranches',
  label: { en: 'List branches' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `listed GitLab branches in ${name}`,
          'listed GitLab branches',
        )
      : `listed GitLab branches ${calls.length} times`,
  description: 'List a project’s branches, optionally matching a search.',
  input: z.object({ project, search: z.string().optional(), ...pageFields }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${projectPath(input.project)}/repository/branches`, branch, {
      query: { search: input.search, ...pageQuery(input) },
      signal,
    }),
});
