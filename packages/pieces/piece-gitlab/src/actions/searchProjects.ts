import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { pageFields, pageOutput, pageQuery } from '../fields.js';
import { project } from '../resources.js';

const output = pageOutput(project);

export const searchProjects = defineAction({
  slug: 'searchProjects',
  label: { en: 'Search projects' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.search,
          (search) => `searched GitLab projects for ${search}`,
          'searched GitLab projects',
        )
      : `ran ${calls.length} GitLab project searches`,
  description:
    'Search the projects the connection can see, by name or path. Set membership to list only projects the account belongs to.',
  input: z.object({
    search: z.string().optional(),
    membership: z.boolean().optional(),
    ...pageFields,
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page('/projects', project, {
      query: {
        search: input.search,
        membership: input.membership,
        order_by: 'last_activity_at',
        simple: true,
        ...pageQuery(input),
      },
      signal,
    }),
});
