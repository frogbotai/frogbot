import type { FrogBotRequest } from 'frogbot';
import { type pieceFileInput, readPieceFile } from 'frogbot/pieces';
import type { z } from 'zod';

export async function loadAttachment(
  req: FrogBotRequest,
  value: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Trello', { id: value.fileId, overrideAccess });

  return {
    name: value.name ?? file.filename,
    type: file.mimeType,
    data: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
  };
}
