import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { emailOutput, findEmails, searchFields } from '../mail.js';

const inputSchema = z.object({
  ...searchFields,
  maxResults: z.number().int().min(1).max(500).default(20),
});

export const searchEmails = defineAction({
  slug: 'searchEmails',
  label: { en: 'Search emails' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `searched Gmail ${calls.length} times`;

    const { query, subject, from } = calls[0].input;
    const bySender = quoted(
      from,
      (sender) => `searched Gmail for emails from ${sender}`,
      'searched Gmail',
    );

    return quoted(
      [query, subject].find((value) => value?.trim()),
      (terms) => `searched Gmail for ${terms}`,
      bySender,
    );
  },
  description: 'Search emails using Gmail search syntax and common filters.',
  input: inputSchema,
  output: z.array(emailOutput),
  idempotent: true,
  run: ({ client, input, req, overrideAccess }) =>
    findEmails({ client, req, input, overrideAccess }),
});
