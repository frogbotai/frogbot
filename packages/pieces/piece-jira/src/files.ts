import { type FrogBotRequest, type pieceFileInput, readPieceFile } from 'frogbot/pieces';
import type { z } from 'zod';

/** Reads a FrogBot file's bytes from storage. */
export async function loadFile(
  req: FrogBotRequest,
  value: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Jira', { id: value.fileId, overrideAccess });

  return {
    data: new Uint8Array(file.data),
    name: value.name ?? file.filename,
    mimeType: file.mimeType,
  };
}
