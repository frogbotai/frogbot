import { docxText } from './docxText.js';
import { limitText } from './limitText.js';
import type { OfficeTextProps } from './officeText.js';
import { pptxText } from './pptxText.js';
import { xlsxText } from './xlsxText.js';
import { checkOfficeZip, OfficeFileError, type OfficeFileErrorReason } from './zipGuard.js';

export type OfficeResult = { text: string } | { error: OfficeFileErrorReason; cause?: unknown };

async function convert({ bytes, filename, kind }: OfficeTextProps): Promise<string> {
  const archive = await checkOfficeZip(bytes);

  const text =
    kind === 'docx'
      ? await docxText(archive)
      : kind === 'pptx'
        ? pptxText(archive)
        : await xlsxText({ bytes: archive, filename });

  return limitText({ text, filename });
}

export async function readOffice(props: OfficeTextProps): Promise<OfficeResult> {
  try {
    return { text: await convert(props) };
  } catch (error) {
    if (error instanceof OfficeFileError) return { error: error.reason, cause: error.cause };

    return { error: 'invalid', cause: error };
  }
}
