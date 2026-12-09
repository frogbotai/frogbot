import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, filesCollectionSlug, savedPieceFile } from 'frogbot/pieces';

export const savedFile = savedPieceFile;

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
}) {
  filesCollectionSlug(req, 'Google Sheets');

  req.signal?.throwIfAborted();
  const doc = await createPieceFile(req, 'Google Sheets', {
    overrideAccess,
    file: { data, name, mimetype: mimeType, size: data.length },
  });

  return { id: doc.id, filename: name, ...(typeof doc.url === 'string' ? { url: doc.url } : {}) };
}
