import { createPieceFile, type FrogBotRequest, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

const label = 'Jira';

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
  const file = await readPieceFile(req, label, { id: value.fileId, req, overrideAccess });

  return {
    data: new Uint8Array(file.data),
    name: value.name ?? file.filename,
    mimeType: file.mimeType,
  };
}

export const savedFile = z.object({
  fileId: z.union([z.string(), z.number()]),
  name: z.string(),
  mimeType: z.string(),
  size: z.number(),
  url: z.string().nullable(),
});

/** Saves bytes into the app's files collection as the caller. */
export async function saveFile(
  req: FrogBotRequest,
  file: { data: Buffer; name: string; mimeType: string },
  overrideAccess: boolean,
): Promise<z.output<typeof savedFile>> {
  req.signal?.throwIfAborted();

  const doc = await createPieceFile(req, label, {
    file: { data: file.data, mimetype: file.mimeType, name: file.name, size: file.data.length },
    req,
    overrideAccess,
  });

  return {
    fileId: doc.id,
    name: file.name,
    mimeType: file.mimeType,
    size: file.data.length,
    url: typeof doc.url === 'string' ? doc.url : null,
  };
}
