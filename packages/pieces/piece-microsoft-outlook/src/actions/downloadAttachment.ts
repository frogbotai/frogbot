import { filesCollectionSlug } from 'frogbot/pieces';
import { z } from 'zod';

import { identifier } from '../config.js';
import { defineAction } from '../define.js';
import { graphAttachment, saveAttachments, savedAttachment } from '../files.js';
import { messagePath } from '../mail.js';

export const downloadAttachment = defineAction({
  slug: 'downloadAttachment',
  label: { en: 'Download attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'downloaded Outlook attachments'
      : `downloaded attachments from ${calls.length} Outlook emails`,
  description:
    "Save an email's file attachments into FrogBot files: all of them, or one by id. Attached Outlook items are skipped.",
  input: z.object({ messageId: identifier, attachmentId: identifier.optional() }),
  output: z.array(savedAttachment),
  idempotent: false,
  async run({ client, input, req, signal, overrideAccess }) {
    filesCollectionSlug(req, 'Microsoft Outlook');

    const path = `${messagePath(client.mailbox, input.messageId)}/attachments`;
    const found = input.attachmentId
      ? [
          await client.request(
            `${path}/${encodeURIComponent(input.attachmentId)}`,
            graphAttachment,
            { signal },
          ),
        ]
      : await client.list(path, graphAttachment, { signal });

    return saveAttachments(req, found, overrideAccess);
  },
});
