import { z } from 'zod';

import { defineAction } from '../define.js';
import { jobId, project, projectLine, projectPath } from '../fields.js';
import { job } from '../resources.js';

export const playJob = defineAction({
  slug: 'playJob',
  label: { en: 'Run manual job' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `ran a manual GitLab job in ${name}`,
          'ran a manual GitLab job',
        )
      : `ran ${calls.length} manual GitLab jobs`,
  description: 'Start a manual job.',
  input: z.object({ project, jobId }),
  output: job,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/jobs/${input.jobId}/play`, job, {
      method: 'POST',
      signal,
    }),
});
