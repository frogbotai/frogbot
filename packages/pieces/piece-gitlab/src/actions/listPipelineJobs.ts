import { z } from 'zod';

import { defineAction } from '../define.js';
import {
  pageFields,
  pageOutput,
  pageQuery,
  pipelineId,
  project,
  projectLine,
  projectPath,
} from '../fields.js';
import { job } from '../resources.js';

const output = pageOutput(job);

export const listPipelineJobs = defineAction({
  slug: 'listPipelineJobs',
  label: { en: 'List pipeline jobs' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `listed GitLab pipeline jobs in ${name}`,
          'listed GitLab pipeline jobs',
        )
      : `listed jobs of ${calls.length} GitLab pipelines`,
  description:
    'List a pipeline’s jobs, with the job IDs getJobLog, retryJob, playJob and cancelJob take. Filter by status with scope.',
  input: z.object({
    project,
    pipelineId,
    scope: z
      .array(
        z.enum([
          'created',
          'pending',
          'running',
          'failed',
          'success',
          'canceled',
          'skipped',
          'waiting_for_resource',
          'manual',
        ]),
      )
      .optional(),
    includeRetried: z.boolean().optional(),
    ...pageFields,
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${projectPath(input.project)}/pipelines/${input.pipelineId}/jobs`, job, {
      query: { scope: input.scope, include_retried: input.includeRetried, ...pageQuery(input) },
      signal,
    }),
});
