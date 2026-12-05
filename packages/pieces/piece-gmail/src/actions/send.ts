import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from '../define.js';
import { createRawMessage, messageBody, messageOutput, recipients } from '../mail.js';

const inputSchema = z.object({
  ...recipients,
  subject: z.string(),
  ...messageBody,
  replyTo: z.array(z.string().email()).optional(),
  senderName: z.string().optional(),
  from: z.string().email().optional(),
  inReplyTo: z.string().optional(),
  draft: z.boolean().default(false),
});

export const send = defineAction({
  slug: 'send',
  label: { en: 'Send email' },
  summary: ({ calls }) => {
    if (calls.length > 1) {
      const drafted = calls.filter(({ input }) => input.draft).length;
      const sent = calls.length - drafted;

      if (drafted === 0) return `sent ${sent} emails with Gmail`;
      if (sent === 0) return `drafted ${drafted} emails in Gmail`;

      return `sent ${sent} and drafted ${drafted} emails in Gmail`;
    }

    const { draft, subject } = calls[0].input;
    const verb = draft ? 'drafted' : 'sent';

    return quoted(
      subject,
      (title) => `${verb} email ${title} with Gmail`,
      `${verb} an email with Gmail`,
    );
  },
  description: 'Send an email or save it as a draft.',
  input: inputSchema,
  output: messageOutput,
  idempotent: false,
  async run({ client, input, req, overrideAccess }) {
    let threadId: string | undefined;
    const extraHeaders: string[] = [];
    if (input.inReplyTo) {
      extraHeaders.push(`References: ${input.inReplyTo}`, `In-Reply-To: ${input.inReplyTo}`);

      threadId =
        (await client.users.messages.list({ userId: 'me', q: `Rfc822msgid:${input.inReplyTo}` }))
          .data.messages?.[0]?.threadId ?? undefined;
    }

    const message = {
      threadId,
      raw: await createRawMessage({ input, req, overrideAccess, extraHeaders }),
    };

    const sent = input.draft
      ? ((await client.users.drafts.create({ userId: 'me', requestBody: { message } })).data
          .message ?? {})
      : (await client.users.messages.send({ userId: 'me', requestBody: message })).data;

    return sent as z.output<typeof messageOutput>;
  },
});
