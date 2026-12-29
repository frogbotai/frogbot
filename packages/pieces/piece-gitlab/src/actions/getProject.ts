import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectLine, projectPath } from '../fields.js';
import { project as projectOutput } from '../resources.js';

export const getProject = defineAction({
  slug: 'getProject',
  label: { en: 'Get project' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `got GitLab project ${name}`,
          'got a GitLab project',
        )
      : `got ${calls.length} GitLab projects`,
  description: 'Get a GitLab project by ID or full path.',
  input: z.object({ project }),
  output: projectOutput,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(projectPath(input.project), projectOutput, { signal }),
});
