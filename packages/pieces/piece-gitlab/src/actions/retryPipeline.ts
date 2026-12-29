import { z } from 'zod';

import { defineAction } from '../define.js';
import { pipelineId, project, projectLine, projectPath } from '../fields.js';
import { pipeline } from '../resources.js';

export const retryPipeline = defineAction({
  slug: 'retryPipeline',
  label: { en: 'Retry pipeline' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `retried a GitLab pipeline in ${name}`,
          'retried a GitLab pipeline',
        )
      : `retried ${calls.length} GitLab pipelines`,
  description: 'Retry the failed and canceled jobs of a pipeline.',
  input: z.object({ project, pipelineId }),
  output: pipeline,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/pipelines/${input.pipelineId}/retry`, pipeline, {
      method: 'POST',
      signal,
    }),
});
