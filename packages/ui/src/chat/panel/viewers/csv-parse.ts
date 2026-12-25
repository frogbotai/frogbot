/**
 * Parsed rows. `total` counts every row, header included, when the parse read to the end;
 * `width` is the most fields any row had, counting fields past the column cap.
 */
export type CsvRows = { rows: string[][]; total?: number; width: number };

/** What the CSV worker is asked to read: up to `limit` rows, header included, of `columns` fields. */
export type CsvParseProps = { columns: number; delimiter: string; limit: number; text: string };

const FIRST_ROWS = 100;

/**
 * Parses RFC 4180 CSV: quoted fields with `""` escapes and line breaks, CRLF or LF rows. It keeps
 * the first `limit` rows and, with `count`, reads on to report the total. Each row keeps its first
 * `columns` fields.
 */
export function parseCsv(
  text: string,
  delimiter: string,
  limit: number,
  count: boolean,
  columns = Infinity,
): CsvRows {
  const rows: string[][] = [];
  let row: string[] = [];
  let fields = 0;
  let field = '';
  let quoted = false;
  let width = 0;
  let total = 0;
  let index = 0;

  const endField = () => {
    if (row.length < columns) row.push(field);
    fields += 1;
    field = '';
  };

  const endRow = () => {
    endField();
    if (fields > width) width = fields;
    if (total < limit) rows.push(row);
    total += 1;
    row = [];
    fields = 0;
  };

  while (index < text.length) {
    const char = text[index];

    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 2;

        continue;
      }

      if (char === '"') quoted = false;
      else field += char;

      index += 1;

      continue;
    }

    if (char === '"' && field === '') {
      quoted = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      endRow();
      if (!count && total >= limit) return { rows, width };
    } else {
      field += char;
    }

    index += 1;
  }

  if (field !== '' || row.length > 0 || fields > 0) endRow();

  return count ? { rows, total, width } : { rows, width };
}

/** Reads the first rows, so the table shows at once, then all of them with the total. */
export function readCsv(props: CsvParseProps, onRows: (rows: CsvRows) => void): void {
  const { columns, delimiter, limit, text } = props;

  onRows(parseCsv(text, delimiter, FIRST_ROWS, false, columns));
  onRows(parseCsv(text, delimiter, limit, true, columns));
}

/** The delimiters a `.csv` file is sniffed for, in the order a tie goes. */
export const CSV_DELIMITERS = [',', '\t', ';', '|'] as const;

const SNIFF_CHARS = 64 * 1024;
const SNIFF_LINES = 20;

/**
 * Guesses a CSV file's delimiter from its first lines: the candidate that splits the most lines
 * into the same number of fields, then the one that splits them into more. Delimiters inside
 * quotes don't count. A file none of them split reads as comma-separated.
 */
export function sniffDelimiter(text: string): string {
  const lines: number[][] = [];
  let tally = CSV_DELIMITERS.map(() => 0);
  let filled = false;
  let quoted = false;
  let index = 0;
  const end = Math.min(text.length, SNIFF_CHARS);

  for (; index < end && lines.length < SNIFF_LINES; index += 1) {
    const char = text[index];

    if (char === '"') {
      quoted = !quoted;
      filled = true;
    } else if (quoted) {
      continue;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      if (filled) lines.push(tally);
      tally = CSV_DELIMITERS.map(() => 0);
      filled = false;
    } else {
      const which = CSV_DELIMITERS.indexOf(char as (typeof CSV_DELIMITERS)[number]);

      if (which !== -1) tally[which] += 1;
      filled = true;
    }
  }

  if (filled && (index >= text.length || lines.length === 0)) lines.push(tally);

  let best: string = ',';
  let bestSame = 0;
  let bestFields = 0;

  CSV_DELIMITERS.forEach((delimiter, which) => {
    const first = lines[0]?.[which] ?? 0;

    if (first === 0) return;

    const same = lines.filter((counts) => counts[which] === first).length;

    if (same > bestSame || (same === bestSame && first > bestFields)) {
      best = delimiter;
      bestSame = same;
      bestFields = first;
    }
  });

  return best;
}
