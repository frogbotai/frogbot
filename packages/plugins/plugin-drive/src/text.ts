import { unzipSync } from 'fflate';
import type { DocID, FrogBotRequest } from 'frogbot';
import { formatPointer, officeKind, officeText } from 'frogbot';
import {
  checkOfficeZip,
  embedFromText,
  getEmbedFromOptions,
  toPayloadRequest,
  updateColumns,
} from 'frogbot/internal';
import { readPieceFile } from 'frogbot/pieces';

import type { DriveRuntime } from './runtime.js';

/** Searchable text kept per file; longer text is cut at this many characters. */
export const MAX_TEXT = 200_000;

const MAX_BYTES = 50 * 1024 * 1024;

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;

const MAX_SLIDES = 500;

const MAX_DECK_BYTES = 50 * 1024 * 1024;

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

/**
 * A PowerPoint deck's text, slide by slide, read from each slide's `<a:t>` runs. Refuses a deck
 * that core's Office zip guard refuses, or whose slides inflate past 50 MB together.
 */
export async function pptxText(bytes: Uint8Array): Promise<string> {
  await checkOfficeZip(bytes);

  let slides = 0;
  let budget = MAX_DECK_BYTES;
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!SLIDE.test(name) || ++slides > MAX_SLIDES) return false;

      budget -= originalSize;

      if (budget < 0) throw new Error('[plugin-drive] The deck is too large to read.');

      return true;
    },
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

/**
 * The `drive-text` job: stores a file's text in its hidden `text` field, for search, then fills any
 * `embedFrom` vector field from it. Skips the write when a newer upload replaced the file meanwhile.
 */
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

  const stored = text ? text.slice(0, MAX_TEXT) : null;
  const sha256 = typeof file.doc.sha256 === 'string' ? file.doc.sha256 : null;
  const pr = toPayloadRequest(req);

  await updateColumns({
    req: pr,
    collection: runtime.filesSlug,
    where: { id: { equals: id }, sha256: sha256 ? { equals: sha256 } : { exists: false } },
    data: { text: stored },
  });

  const current = await req.frogbot.db.findOne<Record<string, unknown> & { id: DocID }>({
    collection: runtime.filesSlug,
    where: { id: { equals: id } },
    req: pr,
  });

  if (current && (current.sha256 ?? null) === sha256 && (current.text ?? null) === stored) {
    await embedText(runtime, req, { ...current, id });
  }
}

async function embedText(
  runtime: DriveRuntime,
  req: FrogBotRequest,
  doc: Record<string, unknown> & { id: DocID },
): Promise<void> {
  const { fields } = toPayloadRequest(req).payload.collections[runtime.filesSlug].config;
  const data: Record<string, unknown> = {};

  for (const field of fields) {
    const hooks = 'hooks' in field ? field.hooks?.beforeChange : undefined;

    if (!('name' in field) || !Array.isArray(hooks)) continue;

    const options = hooks.map(getEmbedFromOptions).find(Boolean);

    if (!options) continue;

    const source = embedFromText(options, doc);

    data[field.name] = source
      ? (
          await req.frogbot.embed({
            model: options.model,
            value: source,
            req,
            overrideAccess: true,
          })
        ).embedding
      : null;
  }

  if (Object.keys(data).length === 0) return;

  await req.frogbot.db.updateOne({
    collection: runtime.filesSlug,
    id: doc.id,
    data,
    req: toPayloadRequest(req),
    returning: false,
  });
}
