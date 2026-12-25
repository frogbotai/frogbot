import readXlsxFile from 'read-excel-file/universal';

import { formatNumber } from './excel-format.js';
import { OfficeZipError, readZip, repackZip } from './office-zip.js';

const utf8 = new TextDecoder();
const encoder = new TextEncoder();

const SHEET = /^xl\/worksheets\/[^/]+\.xml$/;
const ROW = /<row\b([^>]*)>/g;
const CELL = /<c\b[^>]*?\sr="([A-Z]{1,3})(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
const SHEET_ENTRY = /<sheet\b([^>]*)\/?>/g;
const RELATIONSHIP = /<Relationship\b([^>]*)\/?>/g;
const NUM_FMT = /<numFmt\b([^>]*)\/?>/g;
const CELL_XFS = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/;
const XF = /<xf\b([^>]*?)\/?>/g;
const CELL_START = /<c\b([^>]*?)\/?>/g;

const BUILT_IN_FORMATS: Record<number, string> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  5: '"$"#,##0_);("$"#,##0)',
  6: '"$"#,##0_);[Red]("$"#,##0)',
  7: '"$"#,##0.00_);("$"#,##0.00)',
  8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  9: '0%',
  10: '0.00%',
  37: '#,##0_);(#,##0)',
  38: '#,##0_);[Red](#,##0)',
  39: '#,##0.00_);(#,##0.00)',
  40: '#,##0.00_);[Red](#,##0.00)',
};

/**
 * How a cell reads: `s` text, `n` a number, `b` TRUE or FALSE, `d` a date. One letter per cell,
 * so a row's kinds travel from the worker as one short string.
 */
export type ExcelCellKind = 'b' | 'd' | 'n' | 's';

/**
 * One worksheet's first rows, each cell as it reads, with each row's cell kinds, and how many rows
 * and columns the sheet has in all.
 */
export type ExcelSheet = {
  name: string;
  rows: string[][];
  kinds: string[];
  totalRows: number;
  totalColumns: number;
};

/** What the Excel worker posts back: the workbook's sheets, or that it couldn't read them. */
export type ExcelResult = { sheets: ExcelSheet[] } | { error: 'invalid' | 'too-large' };

/** The most a sheet keeps: its first `rows` rows and first `columns` columns. */
export type ExcelLimits = { columns: number; rows: number };

/** The column number of a letter reference: `A` is 1, `Z` 26, `AA` 27. */
export function columnNumber(letters: string): number {
  let column = 0;

  for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64;

  return column;
}

/** The letters Excel heads a column with: 1 is `A`, 27 is `AA`. */
export function columnName(number: number): string {
  let name = '';

  for (let left = number; left > 0; left = Math.floor((left - 1) / 26)) {
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  }

  return name;
}

type Trimmed = { xml: string; totalRows: number; totalColumns: number };

/**
 * A worksheet cut to its first `rows` rows and `columns` columns before the reader sees it, so a
 * sheet of a million rows reads as fast as its first rows, and how big it was.
 */
export function trimSheet(xml: string, { columns, rows }: ExcelLimits): Trimmed {
  let totalRows = 0;
  let totalColumns = 0;
  let cut: number | undefined;
  let index = 0;

  for (const match of xml.matchAll(ROW)) {
    const stated = Number(attribute(match[1], 'r'));
    const number = Number.isInteger(stated) && stated > 0 ? stated : index + 1;

    index = number;
    totalRows = Math.max(totalRows, number);

    if (cut === undefined && number > rows) cut = match.index;
  }

  for (const [, letters, row] of xml.matchAll(CELL)) {
    totalColumns = Math.max(totalColumns, columnNumber(letters));
    totalRows = Math.max(totalRows, Number(row));
  }

  let kept = xml;

  if (cut !== undefined) {
    const end = xml.indexOf('</sheetData>', cut);

    kept = end === -1 ? xml.slice(0, cut) : xml.slice(0, cut) + xml.slice(end);
  }

  if (totalColumns > columns) {
    kept = kept.replace(CELL, (cell: string, letters: string) =>
      columnNumber(letters) > columns ? '' : cell,
    );
  }

  return { xml: kept, totalRows, totalColumns };
}

function attribute(attributes: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function readNumberFormats(styles: string | undefined): (string | undefined)[] {
  if (!styles) return [];

  const custom = new Map<number, string>();

  for (const [, attributes] of styles.matchAll(NUM_FMT)) {
    const id = Number(attribute(attributes, 'numFmtId'));
    const code = attribute(attributes, 'formatCode');

    if (Number.isInteger(id) && code !== undefined) custom.set(id, decodeXml(code));
  }

  const xfs = CELL_XFS.exec(styles)?.[1] ?? '';

  return Array.from(xfs.matchAll(XF), ([, attributes]) => {
    const id = Number(attribute(attributes, 'numFmtId') ?? 0);

    return custom.get(id) ?? BUILT_IN_FORMATS[id];
  });
}

function readCellStyles(sheet: string): Map<string, number> {
  const styles = new Map<string, number>();

  for (const [, attributes] of sheet.matchAll(CELL_START)) {
    const reference = /^([A-Z]{1,3})(\d+)$/.exec(attribute(attributes, 'r') ?? '');
    const style = Number(attribute(attributes, 's'));

    if (!reference || !Number.isInteger(style) || style <= 0) continue;

    styles.set(`${reference[2]}:${columnNumber(reference[1])}`, style);
  }

  return styles;
}

function sheetPaths(files: Record<string, Uint8Array>): Map<string, string> {
  const workbook = files['xl/workbook.xml'];
  const rels = files['xl/_rels/workbook.xml.rels'];
  const targets = new Map<string, string>();
  const paths = new Map<string, string>();

  if (!workbook || !rels) return paths;

  for (const [, attributes] of utf8.decode(rels).matchAll(RELATIONSHIP)) {
    const id = attribute(attributes, 'Id');
    const target = attribute(attributes, 'Target');

    if (id && target) {
      targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
  }

  for (const [, attributes] of utf8.decode(workbook).matchAll(SHEET_ENTRY)) {
    const name = attribute(attributes, 'name');
    const path = targets.get(attribute(attributes, 'r:id') ?? '');

    if (name && path) paths.set(decodeXml(name), path);
  }

  return paths;
}

const DAY_MS = 86_400_000;

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

const dateTimes = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/**
 * A cell as people read it, and its kind: dates in the reader's locale (Excel stores them without
 * a zone, so they're read as UTC and never shift), numbers in their cell's number `format` when
 * it's one `formatNumber` follows, such as `$1,250,000` or `24.5%`, otherwise without float noise,
 * and booleans as Excel writes them.
 */
export function formatCell(value: unknown, format?: string): [text: string, kind: ExcelCellKind] {
  if (value === null || value === undefined) return ['', 's'];

  if (value instanceof Date) {
    const time = value.getTime();

    if (Number.isNaN(time)) return ['', 's'];

    return [time % DAY_MS === 0 ? dates.format(value) : dateTimes.format(value), 'd'];
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return [String(value), 'n'];

    const formatted = formatNumber(value, format);

    if (formatted !== undefined) return [formatted, 'n'];

    return [String(Number.isInteger(value) ? value : Number(value.toPrecision(12))), 'n'];
  }

  if (typeof value === 'boolean') return [value ? 'TRUE' : 'FALSE', 'b'];

  return [String(value), 's'];
}

/**
 * Reads every worksheet, keeping each one's first `rows` rows and `columns` columns. Each sheet is
 * cut to that size before it's parsed, and the archive is repacked from exactly the entries the
 * zip guard counted.
 */
export async function readWorkbook(buffer: ArrayBuffer, limits: ExcelLimits): Promise<ExcelResult> {
  try {
    const files = readZip(new Uint8Array(buffer), () => true);
    const sizes = new Map<string, Omit<Trimmed, 'xml'>>();
    const cellStyles = new Map<string, Map<string, number>>();
    const formats = readNumberFormats(
      files['xl/styles.xml'] ? utf8.decode(files['xl/styles.xml']) : undefined,
    );

    for (const [name, data] of Object.entries(files)) {
      if (!SHEET.test(name)) continue;

      const { xml, totalColumns, totalRows } = trimSheet(utf8.decode(data), limits);

      files[name] = encoder.encode(xml);
      sizes.set(name, { totalColumns, totalRows });

      if (formats.length > 0) cellStyles.set(name, readCellStyles(xml));
    }

    const paths = sheetPaths(files);
    const sheets = await readXlsxFile(repackZip(files).buffer);

    return {
      sheets: sheets.map(({ sheet, data }) => {
        const path = paths.get(sheet) ?? '';
        const styled = cellStyles.get(path);
        const rows = data
          .slice(0, limits.rows)
          .map((row, rowIndex) =>
            row
              .slice(0, limits.columns)
              .map((value, column) =>
                formatCell(value, formats[styled?.get(`${rowIndex + 1}:${column + 1}`) ?? 0]),
              ),
          );

        const size = sizes.get(path);
        const width = Math.max(0, ...data.map((row) => row.length));

        return {
          name: sheet,
          rows: rows.map((row) => row.map(([text]) => text)),
          kinds: rows.map((row) => row.map(([, kind]) => kind).join('')),
          totalRows: Math.max(size?.totalRows ?? 0, data.length),
          totalColumns: Math.max(size?.totalColumns ?? 0, width),
        };
      }),
    };
  } catch (error) {
    return { error: error instanceof OfficeZipError ? error.reason : 'invalid' };
  }
}
