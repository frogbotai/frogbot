import type { SharedStrings } from './sharedStrings.js';
import { ATTRIBUTE, isBlank, REFERENCE, scanXml } from './xmlScan.js';

type ShortSheet = {
  xml: string;
  strings: number;
};

type CellValue = {
  type: string;
  value: string | undefined;
  inline: string | undefined;
  strings: SharedStrings;
};

type RowScan = {
  prefix: string;
  row: number;
  rows: number;
  column: string;
  widest: string;
  shownRow: number;
  dataRow: number;
  dataColumn: string;
  style: number;
  strings: number;
  inRow: boolean;
  ended: boolean;
};

/** The most rows of a sheet a model gets. */
export const MAX_SHEET_ROWS = 1_000;

const OPENING = /<((?:\w+:)?)sheetData>/;

const NUMBER = /^-?\d+(?:\.\d+)?(?:[Ee][-+]?\d+)?$/;

const INDEX = /^\d+$/;

const ROWS = /[<:](?:row|c)[\s/>]|sheetData|<!/;

function sheetPattern(prefix: string): RegExp {
  const open = `<${prefix}`;
  const close = `</${prefix}`;

  const row = `${open}row r="([1-9]\\d{0,6})"${ATTRIBUTE}* ?(/?)>`;
  const attributes = `r="([A-Z]{1,3})([1-9]\\d{0,6})"(?: s="(\\d{1,6})")?(?: t="(\\w+)")?`;
  const formula = `(?:${open}f${ATTRIBUTE}*(?:/>|>([^<]*)${close}f>))?`;
  const value = `${open}v>([^<]*)${close}v>|${open}v/>`;
  const inline = `${open}is>${open}t(?: xml:space="preserve")?>([^<]*)${close}t>${close}is>`;
  const cell = `${open}c ${attributes} ?(?:/>|>${formula}(?:${value}|${inline})?${close}c>)`;

  return new RegExp(`\\s*(?:${cell}|${row}|(${close}row>)|${close}sheetData>)`, 'y');
}

function isPlain(text: string): boolean {
  return !ROWS.test(text) && !REFERENCE.test(text);
}

function isPast(column: string, other: string): boolean {
  return column.length === other.length ? column > other : column.length > other.length;
}

function isEmptyCell({ type, value, inline, strings }: CellValue): boolean | undefined {
  if (type === 'inlineStr' ? value !== undefined : inline !== undefined) return undefined;

  const text = value ?? inline ?? '';

  if (type === 'str' || type === 'inlineStr') return isBlank(text);

  if (type === 'e') return true;

  if (type !== 'n' && type !== 's' && type !== 'b') return undefined;

  if (text === '') return true;

  if (type === 'n') return NUMBER.test(text) ? false : undefined;

  if (type === 'b') return text === '0' || text === '1' ? false : undefined;

  if (!INDEX.test(text) || Number(text) >= strings.count) return undefined;

  return strings.blank.has(Number(text));
}

function readCell({
  scan,
  match,
  strings,
}: {
  scan: RowScan;
  match: RegExpExecArray;
  strings: SharedStrings;
}): boolean {
  const [, column, row, style, type = 'n', formula, value, inline] = match;

  if (!scan.inRow || Number(row) !== scan.row || !isPast(column, scan.column)) return false;

  if ([formula, value, inline].some((text) => text !== undefined && REFERENCE.test(text))) {
    return false;
  }

  const empty = isEmptyCell({ type, value, inline, strings });

  if (empty === undefined) return false;

  scan.column = column;

  if (isPast(column, scan.widest)) scan.widest = column;

  if (scan.rows < MAX_SHEET_ROWS) {
    if (type === 's') scan.strings = Math.max(scan.strings, Number(value ?? -1) + 1);

    return true;
  }

  if (empty) return true;

  scan.dataRow = scan.row;

  if (isPast(column, scan.dataColumn)) scan.dataColumn = column;

  if (type === 'n' && style) scan.style = Math.max(scan.style, Number(style));

  return true;
}

function readRow({ scan, match }: { scan: RowScan; match: RegExpExecArray }): boolean {
  const row = Number(match[8]);

  if (scan.inRow || row <= scan.row) return false;

  scan.row = row;
  scan.column = '';
  scan.inRow = match[9] === '';

  if (!scan.inRow) scan.rows += 1;

  return true;
}

function readToken(props: {
  scan: RowScan;
  match: RegExpExecArray;
  strings: SharedStrings;
}): boolean {
  const { scan, match } = props;

  if (match[1]) return readCell(props);

  if (match[8]) return readRow(props);

  if (match[10]) {
    if (!scan.inRow) return false;

    scan.inRow = false;
    scan.rows += 1;

    return true;
  }

  scan.ended = true;

  return !scan.inRow;
}

function restOfRows(scan: RowScan): string {
  const { prefix, dataRow, rows, style } = scan;

  if (rows <= MAX_SHEET_ROWS) return '';

  const row = dataRow || scan.shownRow + 1;
  const format = style < 0 ? '' : ` s="${style}"`;
  const extent = `${scan.widest}${scan.row + rows - MAX_SHEET_ROWS - 1}`;

  if (!scan.widest) return `<${prefix}row r="${row}"><${prefix}f r="${extent}"/></${prefix}row>`;

  const value = dataRow ? `<${prefix}v>0</${prefix}v>` : '';
  const cell = `<${prefix}c r="${scan.dataColumn}${row}"${format}><${prefix}f r="${extent}"/>${value}</${prefix}c>`;

  return `<${prefix}row r="${row}">${cell}</${prefix}row>`;
}

/**
 * Keeps a sheet's first 1,000 rows and one row that stands for the rest: it holds the last row
 * number, the widest column and the extent, so the readers report the same size. Resolves with
 * undefined when the XML has a shape that Excel files don't have, or a cell a reader would refuse.
 */
export async function shortSheet({
  chunks,
  strings,
}: {
  chunks: AsyncIterable<Uint8Array>;
  strings: SharedStrings;
}): Promise<ShortSheet | undefined> {
  const kept: string[] = [];
  const ending: string[] = [];

  const scan: RowScan = {
    prefix: '',
    row: 0,
    rows: 0,
    column: '',
    widest: '',
    shownRow: 0,
    dataRow: 0,
    dataColumn: 'A',
    style: -1,
    strings: 0,
    inRow: false,
    ended: false,
  };

  let pattern: RegExp | undefined;

  const rest = await scanXml({
    chunks,
    read: (text) => {
      if (scan.ended) {
        ending.push(text);

        return text.length;
      }

      let end = 0;

      if (!pattern) {
        const opening = OPENING.exec(text);

        if (!opening) return 0;

        end = opening.index + opening[0].length;

        if (!isPlain(text.slice(0, opening.index))) return undefined;

        kept.push(text.slice(0, end));
        scan.prefix = opening[1];
        pattern = sheetPattern(scan.prefix);
      }

      const start = end;

      let keptEnd = end;

      pattern.lastIndex = start;

      for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        const shown = scan.rows < MAX_SHEET_ROWS;

        if (!readToken({ scan, match, strings })) return undefined;

        if (scan.ended) break;

        end = pattern.lastIndex;

        if (shown) {
          keptEnd = end;
          scan.shownRow = scan.row;
        }
      }

      kept.push(text.slice(start, keptEnd));

      if (!scan.ended) return end;

      ending.push(text.slice(end));

      return text.length;
    },
  });

  if (rest === undefined || !scan.ended) return undefined;

  const after = `${ending.join('')}${rest}`;

  const outside = after.trimStart().slice(`</${scan.prefix}sheetData>`.length);

  if (!isPlain(outside)) return undefined;

  return { xml: [...kept, restOfRows(scan), after].join(''), strings: scan.strings };
}
