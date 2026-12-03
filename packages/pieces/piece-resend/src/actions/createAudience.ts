import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ name: z.string() });

export const createAudience = defineAction({
  slug: 'createAudience',
  label: { en: 'Create audience' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `created Resend audience '${calls[0].input.name}'`
      : `created ${calls.length} Resend audiences`,
  description: 'Create an audience',
  idempotent: false,
  input,
  async run({ input, client }) {
    return client.request({ method: 'POST', path: '/audiences', body: { name: input.name } });
  },
});
