import type { FrogBotRequest } from 'frogbot';
import {
  createPieceFile,
  filesCollectionSlug,
  pieceFileId,
  readPieceFile,
  savedPieceFile,
} from 'frogbot/pieces';
import type { z } from 'zod';

export const fileId = pieceFileId;

export const savedFile = savedPieceFile;

export async function loadFile(
  req: FrogBotRequest,
  id: z.output<typeof fileId>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'PDF', { id, overrideAccess });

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
    overrideAccess,
    file: { data: buffer, name, mimetype: mimeType, size: buffer.length },
  });

  return {
    id: doc.id,
    filename: name,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
  };
}
