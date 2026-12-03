import { type FrogBotRequest, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

export const fileInput = z.object({
  fileId: z.union([z.string(), z.number()]).meta({ description: 'A FrogBot files document id.' }),
  name: z.string().optional().meta({ description: 'The file name; defaults to the stored one.' }),
});

/** Reads a FrogBot file's bytes from storage. */
export async function loadFile(
  req: FrogBotRequest,
  value: z.output<typeof fileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Salesforce', { id: value.fileId, req, overrideAccess });

  return { data: file.data, name: value.name ?? file.filename, mimeType: file.mimeType };
}
