import type { PieceJSON } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { emailBody } from '../format.js';

const input = z.object({
  emails: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      subject: z.string(),
      content_type: z.enum(['html', 'text']),
      content: z.string(),
      reply_to: z.string().optional(),
      cc: z.string().optional(),
      bcc: z.string().optional(),
    }),
  ),
  idempotency_key: z.string().optional(),
});

export const sendBatchEmails = defineAction({
  slug: 'sendBatchEmails',
  label: { en: 'Send batch emails' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `sent a batch of ${calls[0].input.emails.length} Resend ${calls[0].input.emails.length === 1 ? 'email' : 'emails'}`
      : `sent ${calls.length} batches of Resend emails`,
  description: 'Send up to 100 emails',
  idempotent: false,
  input,
  async run({ input, client }) {
    const result = await client.request({
      method: 'POST',
      path: '/emails/batch',
      body: input.emails.map((message) => emailBody(message)),
      headers: input.idempotency_key ? { 'Idempotency-Key': input.idempotency_key } : undefined,
    });

    return (result as { data?: PieceJSON[] })?.data ?? [];
  },
});
