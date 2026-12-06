import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ email_id: z.string() }).passthrough();

export const cancelScheduledEmail = defineAction({
  slug: 'cancelScheduledEmail',
  label: { en: 'Cancel scheduled email' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'canceled a scheduled Resend email'
      : `canceled ${calls.length} scheduled Resend emails`,
  description: 'Cancel a scheduled email',
  idempotent: false,
  input,
  async run({ input, client }) {
    return client.request({ method: 'POST', path: `/emails/${input.email_id}/cancel` });
  },
});
