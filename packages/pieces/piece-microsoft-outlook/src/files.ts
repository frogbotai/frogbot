import {
  createPieceFile,
  type FrogBotRequest,
  type pieceFileInput,
  readPieceFile,
  savedPieceFile,
} from 'frogbot/pieces';
import { z } from 'zod';

const label = 'Microsoft Outlook';

/** A Graph attachment. `contentBytes` is base64. */
export const graphAttachment = z.object({
  id: z.string(),
  name: z.string().nullish(),
  contentType: z.string().nullish(),
  contentBytes: z.string().nullish(),
});

export const savedAttachment = savedPieceFile.extend({ attachmentId: z.string() });

/** Reads a FrogBot file from storage as a Graph `fileAttachment`. */
export async function fileAttachment(
  req: FrogBotRequest,
  value: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, label, { id: value.fileId, overrideAccess });

  return {
    '@odata.type': '#microsoft.graph.fileAttachment',
    name: value.name ?? file.filename,
    contentType: file.mimeType,
    contentBytes: file.data.toString('base64'),
  };
}

/** Saves an email's file attachments. Attached Outlook items carry no bytes and are skipped. */
export async function saveAttachments(
  req: FrogBotRequest,
  attachments: z.output<typeof graphAttachment>[],
  overrideAccess: boolean,
) {
  const saved: z.output<typeof savedAttachment>[] = [];

  for (const { id, name, contentType, contentBytes } of attachments) {
    if (!contentBytes) continue;

    const file = await createPieceFile(req, label, {
      file: {
        data: Buffer.from(contentBytes, 'base64'),
        name: name || 'attachment',
        mimeType: contentType || undefined,
      },
      overrideAccess,
    });

    saved.push({ ...file, attachmentId: id });
  }

  return saved;
}
