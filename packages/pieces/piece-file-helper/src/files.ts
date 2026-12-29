import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';
import { lookup } from 'mime-types';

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
