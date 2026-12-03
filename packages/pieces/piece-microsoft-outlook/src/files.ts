import { createPieceFile, type FrogBotRequest, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

const label = 'Microsoft Outlook';

export const fileInput = z.object({
  fileId: z.union([z.string(), z.number()]).meta({ description: 'A FrogBot files document id.' }),
  name: z.string().optional().meta({ description: 'The file name; defaults to the stored one.' }),
});

export const savedFile = z.object({
  fileId: z.union([z.string(), z.number()]),
  name: z.string(),
  mimeType: z.string(),
  size: z.number(),
  url: z.string().nullable(),
});

/** Reads a FrogBot file from storage as a Graph `fileAttachment`. */
export async function fileAttachment(
  req: FrogBotRequest,
  value: z.output<typeof fileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, label, { id: value.fileId, req, overrideAccess });

  return {
    '@odata.type': '#microsoft.graph.fileAttachment',
    name: value.name ?? file.filename,
    contentType: file.mimeType,
    contentBytes: file.data.toString('base64'),
  };
}

/** Saves one Graph `fileAttachment` into the app's files collection. */
export async function saveAttachment(
  req: FrogBotRequest,
  attachment: { name?: string | null; contentType?: string | null; contentBytes: string },
  overrideAccess: boolean,
): Promise<z.output<typeof savedFile>> {
  req.signal?.throwIfAborted();

  const data = Buffer.from(attachment.contentBytes, 'base64');
  const name = attachment.name || 'attachment';
  const mimeType = attachment.contentType || 'application/octet-stream';
  const doc = await createPieceFile(req, label, {
    file: { data, mimetype: mimeType, name, size: data.length },
    req,
    overrideAccess,
  });

  return {
    fileId: doc.id,
    name,
    mimeType,
    size: data.length,
    url: typeof doc.url === 'string' ? doc.url : null,
  };
}
