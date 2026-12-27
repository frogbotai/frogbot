import type { FrogBotRequest } from 'frogbot';
import { type pieceFileInput, readPieceFile } from 'frogbot/pieces';
import type { z } from 'zod';

export async function loadSlackFile(
  req: FrogBotRequest,
  value: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Slack', { id: value.fileId, overrideAccess });

  return {
    data: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
    name: value.name ?? file.filename,
  };
}
