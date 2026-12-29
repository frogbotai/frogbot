import { z } from 'zod';

import { defineAction } from '../define.js';
import { jobId, project, projectLine, projectPath } from '../fields.js';
import { job } from '../resources.js';

export const retryJob = defineAction({
  slug: 'retryJob',
  label: { en: 'Retry job' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `retried a GitLab job in ${name}`,
          'retried a GitLab job',
        )
      : `retried ${calls.length} GitLab jobs`,
  description: 'Retry a job; GitLab starts a new job and returns it.',
  input: z.object({ project, jobId }),
  output: job,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/jobs/${input.jobId}/retry`, job, {
      method: 'POST',
      signal,
    }),
});
