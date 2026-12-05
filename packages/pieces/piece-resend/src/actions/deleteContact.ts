import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ audience_id: z.string(), contact_id: z.string() }).passthrough();

export const deleteContact = defineAction({
  slug: 'deleteContact',
  label: { en: 'Delete contact' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Resend contact' : `deleted ${calls.length} Resend contacts`,
  description: 'Delete an audience contact',
  idempotent: false,
  input,
  async run({ input, client }) {
    return client.request({
      method: 'DELETE',
      path: `/audiences/${input.audience_id}/contacts/${input.contact_id}`,
    });
  },
});
