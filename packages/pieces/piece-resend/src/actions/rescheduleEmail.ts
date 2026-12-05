import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ email_id: z.string() }).passthrough().extend({ scheduled_at: z.string() });

export const rescheduleEmail = defineAction({
  slug: 'rescheduleEmail',
  label: { en: 'Reschedule email' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'rescheduled a Resend email' : `rescheduled ${calls.length} Resend emails`,
  description: 'Reschedule an email',
  idempotent: false,
  input,
  async run({ input, client }) {
    const { email_id, ...body } = input;

    return client.request({ method: 'PATCH', path: `/emails/${email_id}`, body });
  },
});
