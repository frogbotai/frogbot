export type CsvRows = { rows: string[][]; total?: number; wide?: boolean };

/**
 * Parses RFC 4180 CSV: quoted fields with `""` escapes and line breaks, CRLF or LF rows. It keeps
 * the first `limit` rows and, with `count`, reads on to report the total. Each row keeps its first
 * `columns` fields and sets `wide` when it had more. It references nothing outside itself, so the
 * CSV viewer can run its source in a worker.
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
  let field = '';
  let quoted = false;
  let wide = false;
  let total = 0;
  let index = 0;

  const endField = () => {
    if (row.length < columns) row.push(field);
    else wide = true;
    field = '';
  };

  const endRow = () => {
    endField();
    if (total < limit) rows.push(row);
    total += 1;
    row = [];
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
      if (!count && total >= limit) return { rows, wide };
    } else {
      field += char;
    }

    index += 1;
  }

  if (field !== '' || row.length > 0) endRow();

  return count ? { rows, total, wide } : { rows, wide };
}
