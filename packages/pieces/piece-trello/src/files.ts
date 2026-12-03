import type { FrogBotRequest } from 'frogbot';
import { readPieceFile } from 'frogbot/pieces';

export async function loadAttachment(
  req: FrogBotRequest,
  value: { fileId: number | string; name?: string },
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Trello', { id: value.fileId, req, overrideAccess });

  return {
    name: value.name ?? file.filename,
    type: file.mimeType,
    data: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
  };
}
