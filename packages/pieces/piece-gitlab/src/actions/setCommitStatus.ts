import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectPath } from '../fields.js';
import { commitStatus } from '../resources.js';

export const setCommitStatus = defineAction({
  slug: 'setCommitStatus',
  label: { en: 'Set commit status' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `set GitLab commit status ${name}`,
          'set a GitLab commit status',
        )
      : `set ${calls.length} GitLab commit statuses`,
  description:
    'Set an external check’s status on a commit, shown on its merge requests and pipelines.',
  input: z.object({
    project,
    sha: z.string().regex(/^[\da-f]{7,64}$/i),
    state: z.enum(['pending', 'running', 'success', 'failed', 'canceled', 'skipped']),
    name: z
      .string()
      .min(1)
      .optional()
      .meta({ description: 'The check name. GitLab defaults to "default".' }),
    ref: z.string().optional(),
    targetUrl: z.url().optional(),
    description: z.string().optional(),
  }),
  output: commitStatus,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/statuses/${input.sha}`, commitStatus, {
      method: 'POST',
      body: {
        state: input.state,
        name: input.name,
        ref: input.ref,
        target_url: input.targetUrl,
        description: input.description,
      },
      signal,
    }),
});
