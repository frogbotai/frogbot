import { z } from 'zod';

import { identifier } from '../config.js';
import { defineAction } from '../define.js';
import { message, messagePath } from '../mail.js';

export const moveEmail = defineAction({
  slug: 'moveEmail',
  label: { en: 'Move email' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'moved an Outlook email' : `moved ${calls.length} Outlook emails`,
  description: 'Move an email to another folder. The moved email gets a new id.',
  input: z.object({
    messageId: identifier,
    folderId: identifier.meta({
      description: 'A folder id, or a well-known name such as inbox, archive or deleteditems.',
    }),
  }),
  output: message,
  idempotent: false,
  async run({ client, input, signal }) {
    return client.request(`${messagePath(client.mailbox, input.messageId)}/move`, message, {
      method: 'POST',
      body: { destinationId: input.folderId },
      signal,
    });
  },
});
