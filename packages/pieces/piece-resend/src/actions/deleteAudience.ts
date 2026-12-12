import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ audience_id: z.string() }).passthrough();

export const deleteAudience = defineAction({
  slug: 'deleteAudience',
  label: { en: 'Delete audience' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Resend audience' : `deleted ${calls.length} Resend audiences`,
  description: 'Delete an audience',
  idempotent: false,
  input,
  async run({ input, client }) {
    return client.request({ method: 'DELETE', path: `/audiences/${input.audience_id}` });
  },
});
