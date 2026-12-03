import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const telegramFile = z.object({
  fileId: z.union([z.string(), z.number()]),
  name: z.string().optional(),
});

export async function loadTelegramFile(
  req: FrogBotRequest,
  value: z.output<typeof telegramFile>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Telegram', { id: value.fileId, req, overrideAccess });

  return {
    data: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
    name: value.name ?? file.filename,
  };
}
