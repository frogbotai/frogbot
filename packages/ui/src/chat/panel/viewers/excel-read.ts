import readXlsxFile from 'read-excel-file/universal';

import { OfficeZipError, readZip, repackZip } from './office-zip.js';

const MAX_CELLS = 5_000_000;
const REFERENCE = /\sr="([A-Z]{0,3})(\d+)"/g;
const utf8 = new TextDecoder();

/** One worksheet's first rows as text, and how many rows it has. */
export type ExcelSheet = { name: string; rows: string[][]; total: number };

/** What the Excel worker posts back: the workbook's sheets, or that it couldn't read them. */
export type ExcelResult = { sheets: ExcelSheet[] } | { error: 'invalid' | 'too-large' };

function columnNumber(letters: string): number {
  let column = 0;

  for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64;

  return column;
}

const SHEET = /^xl\/worksheets\/[^/]+\.xml$/;

function checkSheetSizes(files: Record<string, Uint8Array>) {
  let cells = 0;

  for (const [name, data] of Object.entries(files)) {
    if (!SHEET.test(name)) continue;

    let rows = 0;
    let columns = 0;

    for (const [, letters, row] of utf8.decode(data).matchAll(REFERENCE)) {
      rows = Math.max(rows, Number(row));
      columns = Math.max(columns, columnNumber(letters));
    }

    cells += Math.max(rows, 1) * Math.max(columns, 1);

    if (cells > MAX_CELLS) throw new OfficeZipError('too-large');
  }
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';

  if (value instanceof Date) {
    const iso = value.toISOString();

    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
  }

  return String(value);
}

/** Reads every worksheet, keeping each one's first `limit` rows as text. */
export async function readWorkbook(buffer: ArrayBuffer, limit: number): Promise<ExcelResult> {
  try {
    const files = readZip(new Uint8Array(buffer), () => true);

    checkSheetSizes(files);

    const sheets = await readXlsxFile(repackZip(files).buffer);

    return {
      sheets: sheets.map(({ sheet, data }) => ({
        name: sheet,
        rows: data.slice(0, limit).map((row) => row.map(cellText)),
        total: data.length,
      })),
    };
  } catch (error) {
    return { error: error instanceof OfficeZipError ? error.reason : 'invalid' };
  }
}
