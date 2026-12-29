import type { FrogBotRequest } from 'frogbot';
import { type pieceFileInput, readPieceFile } from 'frogbot/pieces';
import type { z } from 'zod';

export async function loadFileAttachment(
  req: FrogBotRequest,
  value: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Gmail', { id: value.fileId, overrideAccess });

  return { name: value.name ?? file.filename, type: file.mimeType, data: file.data };
}
