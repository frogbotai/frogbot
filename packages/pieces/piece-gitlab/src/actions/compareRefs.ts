import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectLine, projectPath } from '../fields.js';
import { commit, diff } from '../resources.js';

const output = z.looseObject({
  commit: commit.nullish(),
  commits: z.array(commit),
  diffs: z.array(diff),
  compare_timeout: z.boolean().optional(),
  compare_same_ref: z.boolean().optional(),
  web_url: z.string().optional(),
});

export const compareRefs = defineAction({
  slug: 'compareRefs',
  label: { en: 'Compare branches or commits' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `compared refs in GitLab project ${name}`,
          'compared GitLab refs',
        )
      : `ran ${calls.length} GitLab comparisons`,
  description:
    'Compare two branches, tags or commits: the commits and diffs in to that are not in from.',
  input: z.object({
    project,
    from: z.string().min(1),
    to: z.string().min(1),
    straight: z
      .boolean()
      .optional()
      .meta({ description: 'Compare from and to directly instead of from their merge base.' }),
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/repository/compare`, output, {
      query: { from: input.from, to: input.to, straight: input.straight },
      signal,
    }),
});
