import { z } from 'zod';

import { defineAction } from '../define.js';
import { pageFields, pageOutput, pageQuery, project, projectLine, projectPath } from '../fields.js';
import { pipeline } from '../resources.js';

const output = pageOutput(pipeline);

export const listPipelines = defineAction({
  slug: 'listPipelines',
  label: { en: 'List pipelines' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `listed GitLab pipelines in ${name}`,
          'listed GitLab pipelines',
        )
      : `listed GitLab pipelines ${calls.length} times`,
  description: 'List a project’s CI/CD pipelines, newest first, by branch, commit or status.',
  input: z.object({
    project,
    ref: z.string().optional(),
    sha: z.string().optional(),
    status: z
      .enum([
        'created',
        'waiting_for_resource',
        'preparing',
        'pending',
        'running',
        'success',
        'failed',
        'canceled',
        'skipped',
        'manual',
        'scheduled',
      ])
      .optional(),
    ...pageFields,
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${projectPath(input.project)}/pipelines`, pipeline, {
      query: { ref: input.ref, sha: input.sha, status: input.status, ...pageQuery(input) },
      signal,
    }),
});
