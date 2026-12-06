import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ broadcast_id: z.string() }).passthrough();

export const deleteBroadcast = defineAction({
  slug: 'deleteBroadcast',
  label: { en: 'Delete broadcast' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Resend broadcast' : `deleted ${calls.length} Resend broadcasts`,
  description: 'Delete a broadcast',
  idempotent: false,
  input,
  async run({ input, client }) {
    return client.request({ method: 'DELETE', path: `/broadcasts/${input.broadcast_id}` });
  },
});
