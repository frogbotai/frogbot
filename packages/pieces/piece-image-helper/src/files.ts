import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, pieceFileId, readPieceFile } from 'frogbot/pieces';
import { lookup } from 'mime-types';
import { z } from 'zod';

export const imageFile = pieceFileId;

export const savedImage = z.object({
  id: z.union([z.string().min(1), z.number()]),
  name: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().int().nonnegative(),
  url: z.string().min(1).optional(),
});

export type LoadedImage = {
  data: Buffer;
  name: string;
  extension?: string;
  mimeType: string;
};

export async function loadImage(
  req: FrogBotRequest,
  id: string | number,
  overrideAccess: boolean,
): Promise<LoadedImage> {
  const file = await readPieceFile(req, 'Image Helper', { id, overrideAccess });
  const name = file.filename;
  const extension = name.includes('.') ? name.split('.').pop()?.toLowerCase() : undefined;
  const mimeType =
    typeof file.doc.mimeType === 'string'
      ? file.doc.mimeType
      : (extension && lookup(extension)) || 'application/octet-stream';

  return { data: file.data, name, extension, mimeType };
}

export async function saveImage({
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
}) {
  req.signal?.throwIfAborted();

  const doc = await createPieceFile(req, 'Image Helper', {
    file: { data, name, mimetype: mimeType, size: data.length },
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
