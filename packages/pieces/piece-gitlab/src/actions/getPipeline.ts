import { z } from 'zod';

import { defineAction } from '../define.js';
import { pipelineId, project, projectLine, projectPath } from '../fields.js';
import { pipeline } from '../resources.js';

export const getPipeline = defineAction({
  slug: 'getPipeline',
  label: { en: 'Get pipeline' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `got a GitLab pipeline in ${name}`,
          'got a GitLab pipeline',
        )
      : `got ${calls.length} GitLab pipelines`,
  description: 'Get a pipeline by ID.',
  input: z.object({ project, pipelineId }),
  output: pipeline,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/pipelines/${input.pipelineId}`, pipeline, {
      signal,
    }),
});
