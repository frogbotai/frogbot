import {
  filesCollectionSlug,
  type FrogBotRequest,
  pieceFileInput,
  type PieceRunArgs,
  readPieceFile,
} from 'frogbot/pieces';
import { z } from 'zod';

import { type FrontClient, toBody } from './client.js';

type Attachments = z.output<typeof pieceFileInput>[];

export const messageFields = {
  to: z.array(z.string()).optional(),
  cc: z.array(z.string()).optional(),
  bcc: z.array(z.string()).optional(),
  subject: z.string().optional(),
  body: z.string().min(1),
  attachments: z.array(pieceFileInput).optional(),
};

async function loadAttachments(
  req: FrogBotRequest,
  attachments: Attachments,
  overrideAccess: boolean,
) {
  filesCollectionSlug(req, 'Front');

  return Promise.all(
    attachments.map(async (attachment) => {
      const file = await readPieceFile(req, 'Front', {
        id: attachment.fileId,
        overrideAccess,
      });

      return {
        blob: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
        name: attachment.name || file.filename,
      };
    }),
  );
}

export async function sendMessageBody({
  client,
  path,
  input,
  req,
  overrideAccess,
}: PieceRunArgs<Record<string, unknown> & { attachments?: Attachments }, object, FrontClient> & {
  path: string;
}) {
  const attachments = input.attachments ?? [];
  const fields = toBody(input, ['attachments', 'conversationId']);

  if (attachments.length === 0) return client.request('POST', path, fields);

  const files = await loadAttachments(req, attachments, overrideAccess);
  const form = new FormData();

  const append = (name: string, value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => append(`${name}[${index}]`, entry));
    } else if (value && typeof value === 'object') {
      Object.entries(value).forEach(([key, entry]) => append(`${name}[${key}]`, entry));
    } else if (value !== undefined && value !== '') {
      form.append(name, String(value));
    }
  };

  Object.entries(fields).forEach(([name, value]) => append(name, value));
  files.forEach(({ blob, name }, index) => form.append(`attachments[${index}]`, blob, name));

  return client.request('POST', path, form);
}
