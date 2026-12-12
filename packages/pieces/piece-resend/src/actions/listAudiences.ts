import type { PieceJSON } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

export const listAudiences = defineAction({
  slug: 'listAudiences',
  label: { en: 'List audiences' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'listed Resend audiences'
      : `listed Resend audiences ${calls.length} times`,
  description: 'List audiences',
  idempotent: true,
  input: z.object({}),
  async run({ client }) {
    const result = await client.request({ path: '/audiences' });

    return (result as { data?: PieceJSON[] })?.data ?? [];
  },
});
