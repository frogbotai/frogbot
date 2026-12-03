import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import type { SavedFile } from './schemas.js';

export const fileReference = z.object({
  fileId: z.union([z.string().min(1), z.number()]),
  name: z.string().min(1).optional(),
});

export async function loadFile({
  req,
  file,
  overrideAccess,
}: {
  req: FrogBotRequest;
  file: z.output<typeof fileReference>;
  overrideAccess: boolean;
}): Promise<Buffer> {
  const doc = await readPieceFile(req, 'Dropbox', { id: file.fileId, req, overrideAccess });

  return doc.data;
}

export async function saveFile({
  req,
  data,
  name,
  mimeType,
  overrideAccess,
}: {
  req: FrogBotRequest;
  data: Buffer;
  name: string;
  mimeType: string;
  overrideAccess: boolean;
}): Promise<SavedFile> {
  req.signal?.throwIfAborted();

  const doc = await createPieceFile(req, 'Dropbox', {
    file: { data, name, mimetype: mimeType, size: data.length },
    req,
    overrideAccess,
  });

  return {
    id: doc.id,
    name,
    mimeType,
    size: data.length,
    url: typeof doc.url === 'string' ? doc.url : undefined,
  };
}

export function responseBytes(value: unknown): Buffer {
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }

  throw new Error('[frogbot] Dropbox did not return file bytes.');
}
