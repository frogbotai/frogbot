import type { PieceJSON } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ audience_id: z.string() }).passthrough();

export const listContacts = defineAction({
  slug: 'listContacts',
  label: { en: 'List contacts' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'listed Resend contacts' : `listed Resend contacts ${calls.length} times`,
  description: 'List audience contacts',
  idempotent: true,
  input,
  async run({ input, client }) {
    const result = await client.request({ path: `/audiences/${input.audience_id}/contacts` });

    return (result as { data?: PieceJSON[] })?.data ?? [];
  },
});
