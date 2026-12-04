import type { DocID, FrogBotRequest } from 'frogbot';
import { formatPointer, officeKind, officeText } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { readPieceFile } from 'frogbot/pieces';

import type { DriveRuntime } from './runtime.js';

/** Searchable text kept per file; longer text is cut at this many characters. */
export const MAX_TEXT = 200_000;

const MAX_BYTES = 50 * 1024 * 1024;

const PLAIN = /^(text\/|application\/(json|xml|x-yaml|yaml|csv)\b)/;

async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });

  return text;
}

/** A file's text: Word and Excel through core's `officeText`, then PDF, then plain text. */
export async function extractText({
  bytes,
  filename,
  mimeType,
}: {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
}): Promise<string | undefined> {
  const kind = officeKind({ filename, mediaType: mimeType });

  if (kind) return officeText({ bytes, filename, kind });

  if (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
    return pdfText(bytes);
  }

  if (PLAIN.test(mimeType)) return new TextDecoder().decode(bytes);

  return undefined;
}

/** The `drive-text` job: stores a file's text in its hidden `text` field, for search and `embedFrom`. */
export async function runText(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  id: DocID,
): Promise<void> {
  const file = await readPieceFile(req, 'plugin-drive', {
    id: formatPointer({ role: 'file', id }),
    overrideAccess: true,
    maxBytes: MAX_BYTES,
  }).catch(() => undefined);

  if (!file) return;

  const text = await extractText({
    bytes: file.data,
    filename: file.filename,
    mimeType: file.mimeType,
  }).catch(() => undefined);

  await req.frogbot.db.updateOne({
    collection: runtime.filesSlug,
    id,
    data: { text: text ? text.slice(0, MAX_TEXT) : null },
    req: toPayloadRequest(req),
    returning: false,
  });
}
