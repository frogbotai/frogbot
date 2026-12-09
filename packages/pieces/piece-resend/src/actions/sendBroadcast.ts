import { z } from 'zod';

import { defineAction } from '../define.js';
import { compact } from '../format.js';

const input = z.object({ broadcast_id: z.string() }).passthrough().extend({
  scheduled_at: z.string().optional(),
});

export const sendBroadcast = defineAction({
  slug: 'sendBroadcast',
  label: { en: 'Send broadcast' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Resend broadcast' : `sent ${calls.length} Resend broadcasts`,
  description: 'Send a broadcast',
  idempotent: false,
  input,
  async run({ input, client }) {
    const { broadcast_id } = input;
    const body = compact({ scheduled_at: input.scheduled_at || undefined });

    return client.request({ method: 'POST', path: `/broadcasts/${broadcast_id}/send`, body });
  },
});
