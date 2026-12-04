import { unzipSync } from 'fflate';
import type { DocID, FrogBotRequest } from 'frogbot';
import { formatPointer, officeKind, officeText } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { readPieceFile } from 'frogbot/pieces';

import type { DriveRuntime } from './runtime.js';

/** Searchable text kept per file; longer text is cut at this many characters. */
export const MAX_TEXT = 200_000;

const MAX_BYTES = 50 * 1024 * 1024;

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;

const MAX_SLIDE_BYTES = 5 * 1024 * 1024;

const MAX_SLIDES = 500;

const PLAIN = /^(text\/|application\/(json|xml|x-yaml|yaml|csv)\b)/;

async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });

  return text;
}

function unescapeXml(text: string): string {
  return text.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (entity, name: string) => {
    const named: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
    const lower = name.toLowerCase();

    if (named[lower]) return named[lower];

    const code = lower.startsWith('#x')
      ? parseInt(lower.slice(2), 16)
      : parseInt(lower.slice(1), 10);

    return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

/** A PowerPoint deck's text, slide by slide, read from each slide's `<a:t>` runs. */
export function pptxText(bytes: Uint8Array): string {
  let slides = 0;
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) =>
      SLIDE.test(name) && originalSize <= MAX_SLIDE_BYTES && ++slides <= MAX_SLIDES,
  });

  const decoder = new TextDecoder();

  return Object.entries(files)
    .map(([name, data]) => ({ index: Number(SLIDE.exec(name)?.[1]), xml: decoder.decode(data) }))
    .sort((a, b) => a.index - b.index)
    .map(({ xml }) =>
      [...xml.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)]
        .map(([, run]) => unescapeXml(run ?? ''))
        .join(' '),
    )
    .filter(Boolean)
    .join('\n\n');
}

/** A file's text: Word and Excel through core's `officeText`, then PowerPoint, PDF and plain text. */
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

  if (mimeType === PPTX || filename.toLowerCase().endsWith('.pptx')) return pptxText(bytes);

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
