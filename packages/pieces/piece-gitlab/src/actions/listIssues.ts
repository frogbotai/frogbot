import { z } from 'zod';

import { defineAction } from '../define.js';
import { pageFields, pageOutput, pageQuery, project, projectLine, projectPath } from '../fields.js';
import { issue } from '../resources.js';

const output = pageOutput(issue);

export const listIssues = defineAction({
  slug: 'listIssues',
  label: { en: 'List issues' },
  summary: ({ calls }) =>
    calls.length === 1
      ? projectLine(
          calls[0].input.project,
          (name) => `listed GitLab issues in ${name}`,
          'listed GitLab issues',
        )
      : `listed GitLab issues ${calls.length} times`,
  description: 'List a project’s issues, newest first.',
  input: z.object({
    project,
    state: z.enum(['opened', 'closed', 'all']).optional(),
    search: z.string().optional(),
    labels: z.array(z.string()).optional(),
    assigneeUsername: z.string().optional(),
    authorUsername: z.string().optional(),
    ...pageFields,
  }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(`${projectPath(input.project)}/issues`, issue, {
      query: {
        state: input.state,
        search: input.search,
        labels: input.labels?.join(','),
        assignee_username: input.assigneeUsername,
        author_username: input.authorUsername,
        ...pageQuery(input),
      },
      signal,
    }),
});
