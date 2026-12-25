import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, filesCollectionSlug, pieceFileInput } from 'frogbot/pieces';
import { type gmail_v1 } from 'googleapis';
import { z } from 'zod';

import type { Gmail } from './client.js';
import { loadFileAttachment } from './files.js';

export const recipients = {
  to: z.array(z.string().email()).min(1),
  cc: z.array(z.string().email()).optional(),
  bcc: z.array(z.string().email()).optional(),
};
export const messageBody = {
  body: z.string(),
  bodyType: z.enum(['plainText', 'html']).default('plainText'),
  attachments: z.array(pieceFileInput).optional(),
};
export const searchFields = {
  query: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  subject: z.string().optional(),
  labelIds: z.array(z.string()).optional(),
  includeSpamTrash: z.boolean().default(false),
};
export const messageOutput = z
  .object({
    id: z.string().optional(),
    threadId: z.string().optional(),
    labelIds: z.array(z.string()).optional(),
  })
  .passthrough();
export const emailOutput = z
  .object({
    id: z.string().optional(),
    threadId: z.string().optional(),
    labelIds: z.array(z.string()).optional(),
    snippet: z.string().optional(),
    payload: z.unknown().optional(),
  })
  .passthrough();

function encodedHeader(value: string) {
  return `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;
}

export function splitAddresses(value?: string | null) {
  return (
    value
      ?.split(',')
      .map((address) => address.trim())
      .filter(Boolean) ?? []
  );
}

export function findHeader(message: gmail_v1.Schema$Message, name: string) {
  return message.payload?.headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())
    ?.value;
}

export async function getOriginal(client: Gmail, id: string) {
  return (await client.users.messages.get({ userId: 'me', id, format: 'full' })).data;
}

export async function saveAttachments(
  client: Gmail,
  req: FrogBotRequest,
  message: gmail_v1.Schema$Message,
  overrideAccess: boolean,
) {
  if (!message.id) return message;

  const parts: gmail_v1.Schema$MessagePart[] = [];
  const visit = (items?: gmail_v1.Schema$MessagePart[]) => {
    for (const part of items ?? []) {
      if (part.body?.attachmentId) parts.push(part);
      visit(part.parts);
    }
  };

  visit(message.payload?.parts);

  if (parts.length === 0) return { ...message, attachments: [] };

  filesCollectionSlug(req, 'Gmail');

  const attachments = await Promise.all(
    parts.map(async (part) => {
      const attachmentId = part.body?.attachmentId;
      if (!attachmentId) throw new Error('[frogbot] Gmail attachment is missing its ID.');
      const response = await client.users.messages.attachments.get({
        userId: 'me',
        messageId: message.id!,
        id: attachmentId,
      });

      return createPieceFile(req, 'Gmail', {
        file: {
          data: Buffer.from(response.data.data ?? '', 'base64url'),
          name: part.filename || 'attachment',
          mimeType: part.mimeType ?? undefined,
        },
        overrideAccess,
      });
    }),
  );

  return { ...message, attachments };
}

export async function createRawMessage({
  input,
  req,
  overrideAccess,
  extraHeaders = [],
}: {
  input: {
    attachments?: z.output<typeof pieceFileInput>[];
    body: string;
    bodyType: 'plainText' | 'html';
    bcc?: string[];
    cc?: string[];
    from?: string;
    replyTo?: string[];
    senderName?: string;
    subject: string;
    to: string[];
  };
  req: FrogBotRequest;
  overrideAccess: boolean;
  extraHeaders?: string[];
}) {
  const boundary = `frogbot-${crypto.randomUUID()}`;
  const files = await Promise.all(
    (input.attachments ?? []).map((value) => loadFileAttachment(req, value, overrideAccess)),
  );

  const lines = [
    `To: ${input.to.join(', ')}`,
    ...(input.cc?.length ? [`Cc: ${input.cc.join(', ')}`] : []),
    ...(input.bcc?.length ? [`Bcc: ${input.bcc.join(', ')}`] : []),
    ...(input.replyTo?.length ? [`Reply-To: ${input.replyTo.join(', ')}`] : []),
    ...(input.from
      ? [`From: ${input.senderName ? `${input.senderName} <${input.from}>` : input.from}`]
      : []),
    `Subject: ${encodedHeader(input.subject)}`,
    ...extraHeaders,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: ${input.bodyType === 'html' ? 'text/html' : 'text/plain'}; charset="UTF-8"`,
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(input.body).toString('base64'),
  ];

  for (const file of files) {
    lines.push(
      `--${boundary}`,
      `Content-Type: ${file.type}; name="${file.name}"`,
      `Content-Disposition: attachment; filename="${file.name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      file.data.toString('base64'),
    );
  }

  lines.push(`--${boundary}--`);

  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

function searchQuery(
  input: { query?: string; from?: string; to?: string; subject?: string },
  after?: number,
) {
  return [
    input.query,
    input.from && `from:${input.from}`,
    input.to && `to:${input.to}`,
    input.subject && `subject:${input.subject}`,
    after && `after:${Math.floor(after / 1000)}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Lists the emails that match a search and fetches each one, saving its attachments. */
export async function findEmails({
  client,
  req,
  input,
  after,
  overrideAccess,
}: {
  client: Gmail;
  req: FrogBotRequest;
  input: z.output<z.ZodObject<typeof searchFields>> & { maxResults: number };
  after?: number;
  overrideAccess: boolean;
}) {
  const list = await client.users.messages.list({
    userId: 'me',
    q: searchQuery(input, after),
    labelIds: input.labelIds,
    maxResults: input.maxResults,
    includeSpamTrash: input.includeSpamTrash,
  });

  return Promise.all(
    (list.data.messages ?? []).map(async ({ id }) =>
      id ? saveAttachments(client, req, await getOriginal(client, id), overrideAccess) : {},
    ),
  );
}
