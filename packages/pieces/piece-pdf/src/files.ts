import type { FrogBotRequest } from 'frogbot';
import { type pieceFileId, readPieceFile } from 'frogbot/pieces';
import type { z } from 'zod';

export async function loadFile(
  req: FrogBotRequest,
  id: z.output<typeof pieceFileId>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'PDF', { id, overrideAccess });

  return { data: file.data, name: file.filename, mimeType: file.mimeType };
}
