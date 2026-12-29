import { type PieceJSON, times } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

const input = z.object({ audience_id: z.string() });

export const listContacts = defineAction({
  slug: 'listContacts',
  label: { en: 'List contacts' },
  summary: times('listed Resend contacts'),
  description: 'List audience contacts',
  idempotent: true,
  input,
  async run({ input, client }) {
    const result = await client.request({ path: `/audiences/${input.audience_id}/contacts` });

    return (result as { data?: PieceJSON[] })?.data ?? [];
  },
});
