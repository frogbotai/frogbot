import { z } from 'zod';

import { defineAction } from '../define.js';
import { jobId, project, projectLine, projectPath } from '../fields.js';

export const getJobLog = defineAction({
  slug: 'getJobLog',
  label: { en: 'Get job log' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `read a GitLab job log in ${name}`,
          'read a GitLab job log',
        )
      : `read ${calls.length} GitLab job logs`,
  description:
    'Read a CI job’s log. Long logs keep their end, where failures are, up to maxCharacters.',
  input: z.object({
    project,
    jobId,
    maxCharacters: z.number().int().min(1000).max(1_000_000).default(100_000),
  }),
  output: z.object({ log: z.string(), truncated: z.boolean() }),
  idempotent: true,
  async run({ client, input, signal }) {
    const log = await client.text(`${projectPath(input.project)}/jobs/${input.jobId}/trace`, {
      signal,
    });

    const truncated = log.length > input.maxCharacters;

    return { log: truncated ? log.slice(-input.maxCharacters) : log, truncated };
  },
});
