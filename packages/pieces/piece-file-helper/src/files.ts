import type { FrogBotRequest } from 'frogbot';
import {
  createPieceFile,
  filesCollectionSlug,
  pieceFileId,
  readPieceFile,
  savedPieceFile,
} from 'frogbot/pieces';
import { lookup } from 'mime-types';

export const fileId = pieceFileId;

export const savedFile = savedPieceFile;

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
  const file = await readPieceFile(req, 'Files Helper', { id, overrideAccess });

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
    overrideAccess,
    file: { data, name: filename, mimetype: resolvedMimeType, size: data.length },
  });

  return {
    id: doc.id,
    filename,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
  };
}
