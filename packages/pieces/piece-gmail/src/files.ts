import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const attachment = z.object({
  fileId: z.union([z.string(), z.number()]),
  name: z.string().optional(),
});

export async function loadFileAttachment(
  req: FrogBotRequest,
  value: z.output<typeof attachment>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Gmail', { id: value.fileId, req, overrideAccess });

  return { name: value.name ?? file.filename, type: file.mimeType, data: file.data };
}
