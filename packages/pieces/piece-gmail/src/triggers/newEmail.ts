import { z } from 'zod';

import { definePollingTrigger } from '../define.js';
import { emailOutput, findEmails, searchFields } from '../mail.js';

const inputSchema = z.object({
  ...searchFields,
  maxResults: z.number().int().min(1).max(500).default(100),
});

export const newEmail = definePollingTrigger({
  slug: 'newEmail',
  description: 'Emit newly received emails matching optional filters.',
  type: 'polling',
  schedule: '*/5 * * * *',
  input: inputSchema,
  output: emailOutput,
  async run({ client, input, cursor, req }) {
    const now = Date.now();

    if (typeof cursor !== 'number') return { events: [], cursor: now };

    const events = await findEmails({
      client,
      req,
      input,
      after: cursor,
      overrideAccess: true,
    });

    return { events, cursor: now };
  },
});
