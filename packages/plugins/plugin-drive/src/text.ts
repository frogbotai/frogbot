import { setImmediate } from 'node:timers/promises';

import type { DocID, FrogBotRequest } from 'frogbot';
import { formatPointer, officeKind, officeText } from 'frogbot';
import { embedFromText, getEmbedFromOptions, updateColumns } from 'frogbot/internal';
import { readPieceFile } from 'frogbot/pieces';

import type { DriveRuntime } from './runtime.js';

/** Searchable text kept per file; longer text is cut at this many characters. */
export const MAX_TEXT = 200_000;

const MAX_BYTES = 50 * 1024 * 1024;

const PLAIN = /^(text\/|application\/(json|xml|x-yaml|yaml|csv)\b)/;

async function pdfText(bytes: Uint8Array, limit: number): Promise<string> {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 }).catch(
    (error: unknown) => {
      throw new Error("The PDF can't be opened. It may be damaged or password-protected.", {
        cause: error,
      });
    },
  );

  let text = '';

  try {
    for (let number = 1; number <= pdf.numPages && text.length < limit; number += 1) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const words = items.map((item) =>
        'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '',
      );

      text += `${words.join('')}\n`.replace(/\s+/g, ' ');
      page.cleanup();
      await setImmediate();
    }
  } finally {
    await pdf.destroy();
  }

  return text.trim();
}

/** Whether `extractText` reads a file of this name and media type. */
export function canExtractText({ filename, mimeType }: { filename: string; mimeType: string }) {
  return (
    officeKind({ filename, mediaType: mimeType }) !== undefined ||
    mimeType === 'application/pdf' ||
    filename.toLowerCase().endsWith('.pdf') ||
    PLAIN.test(mimeType)
  );
}

/**
 * A file's text: Word, Excel and PowerPoint through core's `officeText`, which runs core's Office zip
 * guard first, then PDF and plain text. A PDF is read up to the page that reaches `limit` characters.
 */
export async function extractText({
  bytes,
  filename,
  limit = Infinity,
  mimeType,
}: {
  bytes: Uint8Array;
  filename: string;
  limit?: number;
  mimeType: string;
}): Promise<string | undefined> {
  const kind = officeKind({ filename, mediaType: mimeType });

  if (kind) return officeText({ bytes, filename, kind });

  if (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
    return pdfText(bytes, limit);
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
    limit: MAX_TEXT,
    mimeType: file.mimeType,
  }).catch((error: unknown) => {
    req.frogbot.logger.warn(
      { err: error, file: id },
      "[plugin-drive] Could not read a file's text",
    );

    return undefined;
  });

  const stored = text ? text.slice(0, MAX_TEXT) : null;
  const sha256 = typeof file.doc.sha256 === 'string' ? file.doc.sha256 : null;

  await updateColumns({
    req,
    collection: runtime.filesSlug,
    where: { id: { equals: id }, sha256: sha256 ? { equals: sha256 } : { exists: false } },
    data: { text: stored },
  });

  const current = await req.frogbot.db.findOne<Record<string, unknown> & { id: DocID }>({
    collection: runtime.filesSlug,
    where: { id: { equals: id } },
    req,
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
  const { fields } = req.frogbot.collections[runtime.filesSlug].config;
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
    req,
    returning: false,
  });
}
