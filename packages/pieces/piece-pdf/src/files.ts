import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, filesCollectionSlug, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const fileId = z.union([z.string(), z.number()]);

export const savedFile = z.object({
  id: z.union([z.string(), z.number()]),
  filename: z.string(),
  url: z.string().optional(),
});

export async function loadFile(
  req: FrogBotRequest,
  id: z.output<typeof fileId>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'PDF', { id, req, overrideAccess });

  return { data: file.data, name: file.filename, mimeType: file.mimeType };
}

export async function saveFile({
  req,
  data,
  name,
  mimeType,
  overrideAccess,
}: {
  req: FrogBotRequest;
  data: Uint8Array;
  name: string;
  mimeType: string;
  overrideAccess: boolean;
}) {
  filesCollectionSlug(req, 'PDF');

  req.signal?.throwIfAborted();

  const buffer = Buffer.from(data);
  const doc = await createPieceFile(req, 'PDF', {
    req,
    overrideAccess,
    file: { data: buffer, name, mimetype: mimeType, size: buffer.length },
  });

  return {
    id: doc.id,
    filename: name,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
  };
}
