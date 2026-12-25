import { times } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';

const calendar = z
  .object({
    id: z.string(),
    name: z.string().nullish(),
    isDefaultCalendar: z.boolean().nullish(),
    canEdit: z.boolean().nullish(),
    owner: z.object({ name: z.string().nullish(), address: z.string().nullish() }).nullish(),
  })
  .passthrough();

export const listCalendars = defineAction({
  slug: 'listCalendars',
  label: { en: 'List calendars' },
  summary: times('listed Outlook calendars'),
  description: 'List every calendar in the mailbox.',
  input: z.object({}),
  output: z.array(calendar),
  idempotent: true,
  async run({ client, signal }) {
    return client.list(`${client.mailbox}/calendars`, calendar, { signal });
  },
});
