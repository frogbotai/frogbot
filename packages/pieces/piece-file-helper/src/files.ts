import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, filesCollectionSlug, readPieceFile } from 'frogbot/pieces';
import { lookup } from 'mime-types';
import { z } from 'zod';

export const fileId = z.union([z.string(), z.number()]);

export const savedFile = z.object({
  id: z.union([z.string(), z.number()]),
  filename: z.string(),
  url: z.string().optional(),
});

function resolveMimeType(value: unknown, filename: string) {
  if (typeof value === 'string' && value) return value;

  const detected = lookup(filename);

  return typeof detected === 'string' ? detected : 'application/octet-stream';
}

export async function loadFile({
  req,
  id,
  overrideAccess,
}: {
  req: FrogBotRequest;
  id: string | number;
  overrideAccess: boolean;
}) {
  const file = await readPieceFile(req, 'Files Helper', { id, req, overrideAccess });

  return {
    data: Buffer.from(file.data),
    filename: file.filename,
    mimeType: resolveMimeType(file.doc.mimeType, file.filename),
  };
}

export async function saveFile({
  req,
  data,
  filename,
  mimeType,
  overrideAccess,
}: {
  req: FrogBotRequest;
  data: Buffer;
  filename: string;
  mimeType?: string;
  overrideAccess: boolean;
}) {
  filesCollectionSlug(req, 'Files Helper');

  req.signal?.throwIfAborted();

  const resolvedMimeType = resolveMimeType(mimeType, filename);

  const doc = await createPieceFile(req, 'Files Helper', {
    req,
    overrideAccess,
    file: { data, name: filename, mimetype: resolvedMimeType, size: data.length },
  });

  return {
    id: doc.id,
    filename,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
  };
}
