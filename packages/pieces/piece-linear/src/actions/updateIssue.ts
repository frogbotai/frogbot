import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { teamId } from '../config.js';
import { defineAction } from '../define.js';
import { priorities, teamOptions, teams, users } from './options.js';

const inputSchema = z.object({
  teamId,
  issueId: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  stateId: z.string().optional(),
  labelIds: z.array(z.string()).optional(),
  assigneeId: z.string().optional(),
  priority: z.number().int().min(0).max(4).optional(),
});

const output = z.object({ success: z.boolean(), lastSyncId: z.number().optional() }).passthrough();

export const updateIssue = defineAction({
  slug: 'updateIssue',
  label: { en: 'Update issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `updated Linear issue ${title}`,
          'updated a Linear issue',
        )
      : `updated ${calls.length} Linear issues`,
  description: 'Update an existing Linear issue.',
  input: inputSchema,
  output,
  idempotent: true,
  options: {
    teamId: teams,
    issueId: teamOptions('issues'),
    stateId: teamOptions('workflowStates'),
    labelIds: teamOptions('issueLabels'),
    assigneeId: users,
    priority: priorities,
  },
  async run({ client, input }) {
    const { teamId: _, issueId, ...fields } = input;
    const response = await client.updateIssue(issueId, fields);

    return {
      success: response.success,
      lastSyncId: response.lastSyncId,
      issue: { id: response.issueId },
    };
  },
});
