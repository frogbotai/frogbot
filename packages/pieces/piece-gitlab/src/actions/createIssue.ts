import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { project, projectPath } from '../fields.js';
import { issue } from '../resources.js';

export const createIssue = defineAction({
  slug: 'createIssue',
  label: { en: 'Create issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `created GitLab issue ${title}`,
          'created a GitLab issue',
        )
      : `created ${calls.length} GitLab issues`,
  description: 'Create an issue in a project.',
  input: z.object({
    project,
    title: z.string().min(1),
    description: z.string().optional(),
    labels: z.array(z.string()).optional(),
    assigneeIds: z.array(z.number().int().positive()).optional(),
    confidential: z.boolean().optional(),
    dueDate: z.iso.date().optional(),
  }),
  output: issue,
  idempotent: false,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/issues`, issue, {
      method: 'POST',
      body: {
        title: input.title,
        description: input.description,
        labels: input.labels?.join(','),
        assignee_ids: input.assigneeIds,
        confidential: input.confidential,
        due_date: input.dueDate,
      },
      signal,
    }),
});
