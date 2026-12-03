import { z } from 'zod';

import { defineAction } from '../define.js';
import { emailOutput, getOriginal, saveAttachments, searchQuery } from '../mail.js';

const inputSchema = z.object({
  query: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  subject: z.string().optional(),
  labelIds: z.array(z.string()).optional(),
  maxResults: z.number().int().min(1).max(500).default(20),
  includeSpamTrash: z.boolean().default(false),
});

export const searchEmails = defineAction({
  slug: 'searchEmails',
  label: { en: 'Search emails' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `searched Gmail ${calls.length} times`;

    const { query, subject, from } = calls[0].input;

    if (query) return `searched Gmail for '${query}'`;
    if (subject) return `searched Gmail for '${subject}'`;

    return from ? `searched Gmail for emails from '${from}'` : 'searched Gmail';
  },
  description: 'Search emails using Gmail search syntax and common filters.',
  input: inputSchema,
  output: z.array(emailOutput),
  idempotent: true,
  async run({ client, input, req, overrideAccess }) {
    const list = await client.users.messages.list({
      userId: 'me',
      q: searchQuery(input),
      labelIds: input.labelIds,
      maxResults: input.maxResults,
      includeSpamTrash: input.includeSpamTrash,
    });

    return Promise.all(
      (list.data.messages ?? []).map(async ({ id }) =>
        id ? saveAttachments(client, req, await getOriginal(client, id), overrideAccess) : {},
      ),
    );
  },
});
