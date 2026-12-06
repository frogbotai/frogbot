import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { teamId } from '../config.js';
import { defineAction } from '../define.js';
import { projects, teams } from './options.js';

const inputSchema = z.object({
  teamId,
  projectId: z.string(),
  name: z.string(),
  description: z.string().optional(),
  icon: z.string().optional(),
  color: z.string().optional(),
  startDate: z.string().optional(),
  targetDate: z.string().optional(),
  statusId: z.string().optional(),
});

const output = z.object({ success: z.boolean(), lastSyncId: z.number().optional() }).passthrough();

export const updateProject = defineAction({
  slug: 'updateProject',
  label: { en: 'Update project' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `updated Linear project ${name}`,
          'updated a Linear project',
        )
      : `updated ${calls.length} Linear projects`,
  description: 'Update an existing Linear project.',
  input: inputSchema,
  output,
  idempotent: true,
  options: { teamId: teams, projectId: projects },
  async run({ client, input }) {
    const { teamId, projectId, ...fields } = input;
    const response = await client.updateProject(projectId, { teamIds: [teamId], ...fields });

    return {
      success: response.success,
      lastSyncId: response.lastSyncId,
      project: { id: response.projectId },
    };
  },
});
