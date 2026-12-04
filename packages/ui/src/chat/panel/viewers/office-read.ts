import { readWorkbook } from './excel-read.js';
import { canonicalZip, OfficeZipError, readZip } from './office-zip.js';
import { imageType, PRESENTATION_PART } from './pptx-parts.js';

/** What the Office worker is asked to read. */
export type OfficeRequest =
  | { kind: 'excel'; buffer: ArrayBuffer; limit: number }
  | { kind: 'powerpoint'; buffer: ArrayBuffer }
  | { kind: 'word'; buffer: ArrayBuffer };

/** Why an Office file couldn't be read. */
export type OfficeFailure = { error: 'invalid' | 'too-large' };

/** What the Office worker posts back for each kind. */
export type OfficeResult =
  | Awaited<ReturnType<typeof readWorkbook>>
  | { files: Record<string, Uint8Array> }
  | { html: string }
  | OfficeFailure;

function failure(error: unknown): OfficeFailure {
  return { error: error instanceof OfficeZipError ? error.reason : 'invalid' };
}

async function convertWord(buffer: ArrayBuffer): Promise<{ html: string }> {
  const canonical = canonicalZip(new Uint8Array(buffer)).buffer;
  const { default: mammoth } = await import('mammoth');
  const input = { arrayBuffer: canonical, buffer: canonical };
  const result = await mammoth.convertToHtml(input, {
    idPrefix: 'docx-',
    includeEmbeddedStyleMap: false,
  });

  return { html: result.value };
}

/** Reads an Office file: off the main thread in the Office worker, or inline where there are no workers. */
export async function readOffice(request: OfficeRequest): Promise<OfficeResult> {
  try {
    if (request.kind === 'excel') return await readWorkbook(request.buffer, request.limit);

    if (request.kind === 'word') return await convertWord(request.buffer);

    return {
      files: readZip(
        new Uint8Array(request.buffer),
        (name) => PRESENTATION_PART.test(name) || imageType(name) !== undefined,
      ),
    };
  } catch (error) {
    return failure(error);
  }
}

/** The buffers a result can hand back to the main thread without copying. */
export function transferables(result: OfficeResult): ArrayBuffer[] {
  if (!('files' in result)) return [];

  const buffers = Object.values(result.files).flatMap(({ buffer }) =>
    buffer instanceof ArrayBuffer ? [buffer] : [],
  );

  return [...new Set(buffers)];
}
