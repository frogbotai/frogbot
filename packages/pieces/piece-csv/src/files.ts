import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';

export async function loadFile(
  req: FrogBotRequest,
  fileId: string | number,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'CSV', { id: fileId, req, overrideAccess });

  return file.data;
}
