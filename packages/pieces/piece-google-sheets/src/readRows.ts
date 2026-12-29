import type { z } from 'zod';

import { readValues, type SheetsArgs, worksheet } from './client.js';
import { columnLabel, sheetRange } from './columns.js';
import type { readInput } from './schemas.js';

export async function readHeaders(
  args: SheetsArgs<{ spreadsheetId: string; headerRow: number }>,
  title: string,
): Promise<unknown[]> {
  const { spreadsheetId, headerRow } = args.input;
  const [headers] = await readValues({
    ...args,
    spreadsheetId,
    range: sheetRange(title, `${headerRow}:${headerRow}`),
  });

  return headers ?? [];
}

export function mapRow({
  row,
  values,
  headers,
  useHeaderNames,
}: {
  row: number;
  values: unknown[];
  headers: unknown[];
  useHeaderNames: boolean;
}) {
  return {
    row,
    values: Object.fromEntries(
      Array.from({ length: Math.max(values.length, headers.length) }, (_, column) => [
        useHeaderNames && headers[column] ? String(headers[column]) : columnLabel(column),
        String(values[column] ?? ''),
      ]),
    ),
  };
}

export async function readSheet(
  args: SheetsArgs<z.output<typeof readInput>>,
  startRow = 1,
  endRow?: number,
): Promise<{ values: unknown[][]; headers: unknown[] }> {
  const sheet = await worksheet(args);
  const count = sheet.gridProperties?.rowCount;
  if (count != null && startRow > count) return { values: [], headers: [] };
  const end = endRow == null ? '' : Math.min(endRow, count ?? endRow);
  const values = await readValues({
    ...args,
    spreadsheetId: args.input.spreadsheetId,
    range: sheetRange(sheet.title!, `A${startRow}:ZZZ${end}`),
  });

  return { values, headers: values.length ? await readHeaders(args, sheet.title!) : [] };
}

export async function readRows(
  args: SheetsArgs<z.output<typeof readInput>>,
  startRow = 1,
  endRow?: number,
) {
  const { useHeaderNames } = args.input;
  const { values, headers } = await readSheet(args, startRow, endRow);

  return values.map((row, index) =>
    mapRow({ row: startRow + index, values: row, headers, useHeaderNames }),
  );
}
