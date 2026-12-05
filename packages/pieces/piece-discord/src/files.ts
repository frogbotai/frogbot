import type { FrogBotRequest } from 'frogbot';
import { pieceFileId, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const discordAttachment = z.object({
  fileId: pieceFileId,
  name: z.string().optional(),
});

export async function loadDiscordAttachment(
  req: FrogBotRequest,
  attachment: z.output<typeof discordAttachment>,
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
