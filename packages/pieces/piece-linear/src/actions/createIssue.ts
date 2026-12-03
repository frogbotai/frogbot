import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { teamId } from '../config.js';
import { defineAction } from '../define.js';
import { priorities, teamOptions, teams, users } from './options.js';

const inputSchema = z.object({
  teamId,
  title: z.string(),
  description: z.string().optional(),
  stateId: z.string().optional(),
  labelIds: z.array(z.string()).optional(),
  assigneeId: z.string().optional(),
  priority: z.number().int().min(0).max(4).optional(),
  templateId: z.string().optional(),
});

const output = z.object({ success: z.boolean(), lastSyncId: z.number().optional() }).passthrough();

export const createIssue = defineAction({
  slug: 'createIssue',
  label: { en: 'Create issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `created Linear issue ${title}`,
          'created a Linear issue',
        )
      : `created ${calls.length} Linear issues`,
  description: 'Create an issue in a Linear team.',
  input: inputSchema,
  output,
  idempotent: false,
  options: {
    teamId: teams,
    stateId: teamOptions('workflowStates'),
    labelIds: teamOptions('issueLabels'),
    assigneeId: users,
    priority: priorities,
  },
  async run({ client, input }) {
    const response = await client.createIssue(input);

    return {
      success: response.success,
      lastSyncId: response.lastSyncId,
      issue: { id: response.issueId },
    };
  },
});
