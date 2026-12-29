import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { xeroRecord } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { tenant } from '../schemas.js';

const createProjectInput = z.object({
  ...tenant,
  contactId: z.string().min(1),
  name: z.string().min(1),
  deadlineUtc: z.string().datetime().optional(),
  estimateAmount: z.number().optional(),
});

export const createProject = defineAction({
  ...apiDefaults,
  slug: 'createProject',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Xero project ${name}`,
          'created a Xero project',
        )
      : `created ${calls.length} Xero projects`,
  label: 'Create project',
  description: 'Create a Xero project.',
  input: createProjectInput,
  async run({ input, client, signal }) {
    return client.request(
      {
        base: 'projects',
        path: '/Projects',
        method: 'POST',
        tenantId: input.tenantId,
        body: {
          contactId: input.contactId,
          name: input.name,
          deadlineUtc: input.deadlineUtc,
          estimateAmount: input.estimateAmount,
        },
        signal,
      },
      xeroRecord,
    );
  },
});
