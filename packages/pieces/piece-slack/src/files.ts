import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const slackFile = z.object({
  fileId: z.union([z.string(), z.number()]),
  name: z.string().optional(),
});

export async function loadSlackFile(
  req: FrogBotRequest,
  value: z.output<typeof slackFile>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Slack', { id: value.fileId, req, overrideAccess });

  return {
    data: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
    name: value.name ?? file.filename,
  };
}
