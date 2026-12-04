import { z } from 'zod';

import { signal } from '../client.js';
import { identifier } from '../config.js';
import { defineAction } from '../define.js';
import { fileInput } from '../files.js';
import { addresses, attachments, message, messagePath } from '../mail.js';

export const replyToEmail = defineAction({
  slug: 'replyToEmail',
  label: { en: 'Reply to email' },
  summary: ({ calls }) => {
    if (calls.length === 1) {
      return calls[0].input.draft ? 'drafted an Outlook reply' : 'replied to an Outlook email';
    }

    const drafted = calls.filter(({ input }) => input.draft).length;
    const replied = calls.length - drafted;

    if (replied === 0) return `drafted ${drafted} Outlook replies`;

    const emails = `replied to ${replied} Outlook ${replied === 1 ? 'email' : 'emails'}`;

    return drafted === 0
      ? emails
      : `${emails} and drafted ${drafted} ${drafted === 1 ? 'reply' : 'replies'}`;
  },
  description:
    'Reply to an email above the quoted thread, or save the reply as a draft. Reply all also includes the original recipients.',
  input: z.object({
    messageId: identifier,
    body: z.string().meta({ description: 'The reply text, placed above the quoted thread.' }),
    replyAll: z.boolean().default(false),
    cc: z.array(z.email()).optional(),
    bcc: z.array(z.email()).optional(),
    attachments: z.array(fileInput).optional(),
    draft: z.boolean().default(false).meta({ description: 'Save the reply as a draft.' }),
  }),
  output: z.object({ draft: message, sent: z.boolean() }),
  idempotent: false,
  async run({ client, input, req, overrideAccess }) {
    const path = messagePath(client.mailbox, input.messageId);
    const reply = await client.request(
      `${path}/${input.replyAll ? 'createReplyAll' : 'createReply'}`,
      message,
      {
        method: 'POST',
        body: {
          comment: input.body,
          message: {
            ccRecipients: addresses(input.cc),
            bccRecipients: addresses(input.bcc),
            attachments: await attachments(req, input.attachments, overrideAccess),
          },
        },
        signal: signal(req),
      },
    );

    if (input.draft) return { draft: reply, sent: false };

    await client.request(`${messagePath(client.mailbox, reply.id)}/send`, z.unknown(), {
      method: 'POST',
      signal: signal(req),
    });

    return { draft: reply, sent: true };
  },
});
