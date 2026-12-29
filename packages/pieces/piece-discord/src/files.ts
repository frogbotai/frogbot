import type { FrogBotRequest } from 'frogbot';
import { type pieceFileInput, readPieceFile } from 'frogbot/pieces';
import type { z } from 'zod';

export async function loadDiscordAttachment(
  req: FrogBotRequest,
  attachment: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Discord', {
    id: attachment.fileId,
    overrideAccess,
  });

  return {
    name: attachment.name ?? file.filename,
    type: file.mimeType,
    data: new Uint8Array(file.data),
  };
}
