import { type ExcelLimits, readWorkbook } from './excel-read.js';
import { canonicalZip, type DeferredEntry, OfficeZipError, readZipParts } from './office-zip.js';
import { MEDIA_PART, PRESENTATION_PART } from './pptx-parts.js';

/** What the Office worker is asked to read. */
export type OfficeRequest =
  | { kind: 'excel'; buffer: ArrayBuffer; limits: ExcelLimits }
  | { kind: 'powerpoint'; buffer: ArrayBuffer }
  | { kind: 'word'; buffer: ArrayBuffer };

/** Why an Office file couldn't be read. */
export type OfficeFailure = { error: 'invalid' | 'too-large' };

/** What the Office worker posts back for each kind. */
export type OfficeResult =
  | Awaited<ReturnType<typeof readWorkbook>>
  | { files: Record<string, Uint8Array>; media: Record<string, DeferredEntry> }
  | { html: string }
  | OfficeFailure;

function failure(error: unknown): OfficeFailure {
  return { error: error instanceof OfficeZipError ? error.reason : 'invalid' };
}

/**
 * How Word's built-in styles map to the document markup the viewer styles: a title, a subtitle,
 * quotes, captions and code, on top of mammoth's headings, lists, tables and footnotes.
 */
const WORD_STYLE_MAP = [
  "p[style-name='Title'] => h1.docx-title:fresh",
  "p[style-name='Subtitle'] => p.docx-subtitle:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote.docx-intense > p:fresh",
  "p[style-name='Caption'] => p.docx-caption:fresh",
  "p[style-name='Code'] => pre:separator('\\n')",
  "p[style-name='No Spacing'] => p.docx-tight:fresh",
  "r[style-name='Code Char'] => code",
  "r[style-name='Strong'] => strong",
  "r[style-name='Emphasis'] => em",
  'u => u',
  "p[style-name='__frogbot-center'] => p.docx-align-center:fresh",
  "p[style-name='__frogbot-right'] => p.docx-align-right:fresh",
  "p[style-name='__frogbot-justify'] => p.docx-align-justify:fresh",
];

const ALIGNED: Record<string, string> = {
  both: '__frogbot-justify',
  center: '__frogbot-center',
  distribute: '__frogbot-justify',
  end: '__frogbot-right',
  right: '__frogbot-right',
};

type WordParagraph = {
  alignment?: string | null;
  styleId?: string | null;
  styleName?: string | null;
};

type ParagraphTransform = (paragraph: WordParagraph) => WordParagraph;

type MammothWithTransforms = {
  transforms?: { paragraph: (transform: ParagraphTransform) => (element: unknown) => unknown };
};

/** A plain paragraph aligned in Word keeps its alignment; a styled one keeps its style. */
function alignParagraph(paragraph: WordParagraph): WordParagraph {
  const style = paragraph.alignment ? ALIGNED[paragraph.alignment] : undefined;

  if (!style || (paragraph.styleName && paragraph.styleName !== 'Normal')) return paragraph;

  return { ...paragraph, styleId: null, styleName: style };
}

async function convertWord(buffer: ArrayBuffer): Promise<{ html: string }> {
  const canonical = canonicalZip(new Uint8Array(buffer)).buffer;
  const { default: mammoth } = await import('mammoth');
  const input = { arrayBuffer: canonical, buffer: canonical };
  const transforms = (mammoth as unknown as MammothWithTransforms).transforms;
  const result = await mammoth.convertToHtml(input, {
    idPrefix: 'docx-',
    includeEmbeddedStyleMap: false,
    styleMap: WORD_STYLE_MAP,
    ...(transforms ? { transformDocument: transforms.paragraph(alignParagraph) } : {}),
  });

  return { html: result.value };
}

/** Reads an Office file: off the main thread in the Office worker, or inline where there are no workers. */
export async function readOffice(request: OfficeRequest): Promise<OfficeResult> {
  try {
    if (request.kind === 'excel') return await readWorkbook(request.buffer, request.limits);

    if (request.kind === 'word') return await convertWord(request.buffer);

    const { deferred, files } = readZipParts(
      new Uint8Array(request.buffer),
      (name) => PRESENTATION_PART.test(name),
      (name) => MEDIA_PART.test(name),
    );

    return { files, media: deferred };
  } catch (error) {
    return failure(error);
  }
}

/**
 * The buffers a result can hand back to the main thread without copying: each part's, and the
 * archive's own for the media entries a deck keeps compressed until a slide shows them.
 */
export function transferables(result: OfficeResult): ArrayBuffer[] {
  if (!('files' in result)) return [];

  const buffers = [
    ...Object.values(result.files),
    ...Object.values(result.media).map(({ data }) => data),
  ].flatMap(({ buffer }) => (buffer instanceof ArrayBuffer ? [buffer] : []));

  return [...new Set(buffers)];
}
