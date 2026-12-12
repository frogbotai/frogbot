import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { emailBody, send as request } from '../format.js';

const input = z.object({
  to: z.array(z.string()),
  from_name: z.string(),
  from: z.string(),
  bcc: z.array(z.string()).optional(),
  cc: z.array(z.string()).optional(),
  reply_to: z.string().optional(),
  subject: z.string(),
  content_type: z.enum(['html', 'text']),
  content: z.string(),
  scheduled_at: z.string().optional(),
});

export const send = defineAction({
  slug: 'send',
  label: { en: 'Send email' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.subject,
          (subject) => `sent Resend email ${subject}`,
          'sent a Resend email',
        )
      : `sent ${calls.length} Resend emails`,
  description: 'Send a text or HTML email',
  idempotent: false,
  input,
  async run({ input, client }) {
    return request(client, emailBody(input, true), true);
  },
});
