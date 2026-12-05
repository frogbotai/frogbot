import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ domain_id: z.string() }).passthrough();

export const deleteDomain = defineAction({
  slug: 'deleteDomain',
  label: { en: 'Delete domain' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Resend domain' : `deleted ${calls.length} Resend domains`,
  description: 'Delete a domain',
  idempotent: false,
  input,
  async run({ input, client }) {
    return client.request({ method: 'DELETE', path: `/domains/${input.domain_id}` });
  },
});
