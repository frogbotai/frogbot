import { z } from 'zod';

import { defineAction } from '../define.js';
import { issueIid, issueLine, project, projectPath } from '../fields.js';
import { issue } from '../resources.js';

export const updateIssue = defineAction({
  slug: 'updateIssue',
  label: { en: 'Update issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? issueLine(calls[0].input, (ref) => `updated GitLab issue ${ref}`, 'updated a GitLab issue')
      : `updated ${calls.length} GitLab issues`,
  description: 'Change an issue’s title, description, labels or assignees, or close or reopen it.',
  input: z.object({
    project,
    issueIid,
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    stateEvent: z.enum(['close', 'reopen']).optional(),
    labels: z.array(z.string()).optional(),
    addLabels: z.array(z.string()).optional(),
    removeLabels: z.array(z.string()).optional(),
    assigneeIds: z.array(z.number().int().positive()).optional(),
    confidential: z.boolean().optional(),
    dueDate: z.iso.date().nullable().optional(),
  }),
  output: issue,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.request(`${projectPath(input.project)}/issues/${input.issueIid}`, issue, {
      method: 'PUT',
      body: {
        title: input.title,
        description: input.description,
        state_event: input.stateEvent,
        labels: input.labels?.join(','),
        add_labels: input.addLabels?.join(','),
        remove_labels: input.removeLabels?.join(','),
        assignee_ids: input.assigneeIds,
        confidential: input.confidential,
        due_date: input.dueDate,
      },
      signal,
    }),
});
