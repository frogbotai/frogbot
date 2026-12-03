export type CsvRows = { rows: string[][]; total?: number };

/**
 * Parses RFC 4180 CSV: quoted fields with `""` escapes and line breaks, CRLF or LF rows. It keeps
 * the first `limit` rows and, with `count`, reads on to report the total. It references nothing
 * outside itself, so the CSV viewer can run its source in a worker.
 */
export function parseCsv(text: string, delimiter: string, limit: number, count: boolean): CsvRows {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let total = 0;
  let index = 0;

  const endRow = () => {
    row.push(field);
    field = '';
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
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      endRow();
      if (!count && total >= limit) return { rows };
    } else {
      field += char;
    }

    index += 1;
  }

  if (field !== '' || row.length > 0) endRow();

  return count ? { rows, total } : { rows };
}
