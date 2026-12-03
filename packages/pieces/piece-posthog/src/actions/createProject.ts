import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  name: z.string().optional(),
  slackIncomingWebhook: z.string().optional(),
  anonymizeIps: z.boolean().optional(),
  isDemo: z.boolean().optional(),
});

const output = z
  .object({
    id: z.number().int(),
    uuid: z.string(),
    name: z.string(),
    api_token: z.string(),
  })
  .passthrough();

export const createProject = defineAction({
  slug: 'createProject',
  label: { en: 'Create project' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created PostHog project ${name}`,
          'created a PostHog project',
        )
      : `created ${calls.length} PostHog projects`,
  description: 'Create a PostHog project.',
  input: inputSchema,
  output,
  idempotent: false,
  async run({ input, client }) {
    const response = await client.request({
      method: 'POST',
      path: '/api/projects/',
      body: {
        name: input.name,
        slack_incoming_webhook: input.slackIncomingWebhook,
        anonymize_ips: input.anonymizeIps,
        is_demo: input.isDemo,
      },
    });

    return response.body as z.output<typeof output>;
  },
});
