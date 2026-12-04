import { type FrogBotRequest, pieceFileId, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const fileInput = z.object({
  fileId: pieceFileId,
  name: z.string().optional().meta({ description: 'The file name; defaults to the stored one.' }),
});

/** Reads a FrogBot file's bytes from storage. */
export async function loadFile(
  req: FrogBotRequest,
  value: z.output<typeof fileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'HubSpot', { id: value.fileId, overrideAccess });

  return {
    data: new Uint8Array(file.data),
    name: value.name ?? file.filename,
    mimeType: file.mimeType,
  };
}
