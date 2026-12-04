import type { FrogBotRequest } from 'frogbot';
import { pieceFileId, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const attachment = z.object({
  fileId: pieceFileId,
  name: z.string().optional(),
});

export async function loadFileAttachment(
  req: FrogBotRequest,
  value: z.output<typeof attachment>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Gmail', { id: value.fileId, overrideAccess });

  return { name: value.name ?? file.filename, type: file.mimeType, data: file.data };
}
