import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const discordAttachment = z.object({
  fileId: z.union([z.string(), z.number()]),
  name: z.string().optional(),
});

export async function loadDiscordAttachment(
  req: FrogBotRequest,
  attachment: z.output<typeof discordAttachment>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Discord', {
    id: attachment.fileId,
    req,
    overrideAccess,
  });

  return {
    name: attachment.name ?? file.filename,
    type: file.mimeType,
    data: new Uint8Array(file.data),
  };
}
