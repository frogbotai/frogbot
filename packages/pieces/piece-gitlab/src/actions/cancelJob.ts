import { z } from 'zod';

import { defineAction } from '../define.js';
import { jobId, project, projectLine, projectPath } from '../fields.js';
import { job } from '../resources.js';

export const cancelJob = defineAction({
  slug: 'cancelJob',
  label: { en: 'Cancel job' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `canceled a GitLab job in ${name}`,
          'canceled a GitLab job',
        )
      : `canceled ${calls.length} GitLab jobs`,
  description: 'Cancel a pending or running job.',
  input: z.object({ project, jobId }),
  output: job,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/jobs/${input.jobId}/cancel`, job, {
      method: 'POST',
      signal,
    }),
});
