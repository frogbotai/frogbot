import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { compact } from '../format.js';

const input = z.object({
  audience_id: z.string(),
  from: z.string(),
  subject: z.string(),
  name: z.string().optional(),
  reply_to: z.string().optional(),
  preview_text: z.string().optional(),
  content_type: z.enum(['html', 'text']),
  content: z.string(),
});

export const createBroadcast = defineAction({
  slug: 'createBroadcast',
  label: { en: 'Create broadcast' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.subject,
          (subject) => `created Resend broadcast ${subject}`,
          'created a Resend broadcast',
        )
      : `created ${calls.length} Resend broadcasts`,
  description: 'Create a broadcast',
  idempotent: false,
  input,
  async run({ input, client }) {
    const { content, content_type, ...values } = input;

    return client.request({
      method: 'POST',
      path: '/broadcasts',
      body: compact({
        audience_id: values.audience_id,
        from: values.from,
        subject: values.subject,
        name: values.name || undefined,
        reply_to: values.reply_to || undefined,
        preview_text: values.preview_text || undefined,
        [content_type === 'html' ? 'html' : 'text']: content,
      }),
    });
  },
});
