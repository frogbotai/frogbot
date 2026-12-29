import { filesCollectionSlug } from 'frogbot/pieces';
import { z } from 'zod';

import { identifier } from '../config.js';
import { definePollingTrigger } from '../define.js';
import { graphAttachment, saveAttachments, savedAttachment } from '../files.js';
import { message, messagePath } from '../mail.js';
import { pollFolder } from './poll.js';

export const newAttachment = definePollingTrigger({
  slug: 'newAttachment',
  description:
    'Emit each new email with file attachments, after saving the attachments into FrogBot files.',
  type: 'polling',
  schedule: '*/5 * * * *',
  input: z.object({
    folderId: identifier.default('inbox'),
  }),
  output: message.extend({ attachments: z.array(savedAttachment) }),
  async run({ client, input, cursor, req, signal }) {
    const result = await pollFolder(client, {
      folderId: input.folderId,
      cursor,
      filter: 'hasAttachments eq true',
      signal,
    });

    if (result.messages.length > 0) filesCollectionSlug(req, 'Microsoft Outlook');

    const events = [];

    for (const item of result.messages) {
      const found = await client.list(
        `${messagePath(client.mailbox, item.id)}/attachments`,
        graphAttachment,
        { signal },
      );

      const attachments = await saveAttachments(req, found, true);

      if (attachments.length > 0) events.push({ ...item, attachments });
    }

    return { events, cursor: result.cursor };
  },
});
