import { parse } from 'csv-parse/sync';
import { z } from 'zod';

import { defineAction } from './define.js';
import { updatesOutput } from './rows.js';
import {
  cells,
  columnIndex,
  readValues,
  requestOptions,
  rowNumber,
  rowValues,
  sheetInput,
  sheetRange,
  updateOutput,
  valueInputOption,
  worksheet,
} from './shared.js';

const appendRowsInput = sheetInput.extend({
  data: z.discriminatedUnion('format', [
    z.object({ format: z.literal('columns'), rows: z.array(rowValues) }),
    z.object({ format: z.literal('json'), rows: z.array(z.record(z.string(), z.json())) }),
    z.object({ format: z.literal('csv'), text: z.string() }),
  ]),
  headerRow: rowNumber.default(1),
  overwrite: z.boolean().default(false),
  duplicateColumn: z
    .string()
    .regex(/^[A-Z]{1,3}$/)
    .optional(),
  valueInputOption,
});

export const appendRows = defineAction({
  slug: 'appendRows',
  label: { en: 'Append rows' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `added rows to Google Sheets ${calls.length} times`;

    const { data } = calls[0].input;

    if (data.format === 'csv') return 'imported CSV rows into Google Sheets';

    return data.rows.length === 1
      ? 'added a row to Google Sheets'
      : `added ${data.rows.length} rows to Google Sheets`;
  },
  description:
    'Append CSV, JSON, or column-keyed rows; optionally overwrite data or exclude keys already in the worksheet.',
  input: appendRowsInput,
  output: z.object({
    insertedRows: z.number().int().nonnegative(),
    updates: updateOutput.or(updatesOutput),
    clearedRanges: z.array(z.string()).optional(),
  }),
  idempotent: false,
  async run(args) {
    const { input, client, req } = args;
    const sheet = await worksheet(args);
    const headerRange = sheetRange(sheet.title!, `${input.headerRow}:${input.headerRow}`);
    const headers: string[] = (
      (await readValues({ ...args, spreadsheetId: input.spreadsheetId, range: headerRange }))[0] ??
      []
    ).map(String);

    let rows: ReturnType<typeof cells>[];
    if (input.data.format === 'columns') rows = input.data.rows.map((row) => cells(row));
    else if (input.data.format === 'csv') {
      if (!headers.length) throw new Error('CSV import requires a populated worksheet header row.');
      const records = parse(input.data.text, {
        columns: true,
        bom: true,
        skip_empty_lines: true,
      }) as Record<string, string>[];

      rows = records.map((record) => {
        const normalized = Object.fromEntries(
          Object.entries(record).map(([key, value]) => [key.trim().toLowerCase(), value]),
        );

        return headers.map((header) => normalized[header.trim().toLowerCase()] ?? '');
      });
    } else {
      const records = input.data.rows;
      const additions = [...new Set(records.flatMap(Object.keys))].filter(
        (key) => !headers.includes(key),
      );

      headers.push(...additions);
      if (additions.length) {
        await client.sheets.spreadsheets.values.update(
          {
            spreadsheetId: input.spreadsheetId,
            range: headerRange,
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: [headers] },
          },
          requestOptions(req),
        );
      }

      rows = records.map((record) => cells(headers.map((header) => record[header] ?? '')));
    }

    if (input.overwrite) {
      const start = input.headerRow + 1;
      const updates = rows.length
        ? updatesOutput.parse(
            (
              await client.sheets.spreadsheets.values.batchUpdate(
                {
                  spreadsheetId: input.spreadsheetId,
                  requestBody: {
                    valueInputOption: input.valueInputOption,
                    data: [
                      {
                        range: sheetRange(sheet.title!, `A${start}`),
                        majorDimension: 'ROWS',
                        values: rows,
                      },
                    ],
                  },
                },
                requestOptions(req),
              )
            ).data,
          )
        : { totalUpdatedRows: 0 };

      const end = sheet.gridProperties?.rowCount ?? start + rows.length;
      const clearedRanges =
        start + rows.length <= end
          ? ((
              await client.sheets.spreadsheets.values.batchClear(
                {
                  spreadsheetId: input.spreadsheetId,
                  requestBody: {
                    ranges: [sheetRange(sheet.title!, `${start + rows.length}:${end}`)],
                  },
                },
                requestOptions(req),
              )
            ).data.clearedRanges ?? [])
          : [];

      return { insertedRows: rows.length, updates, clearedRanges };
    }

    if (input.duplicateColumn) {
      const index = columnIndex(input.duplicateColumn);
      const existing = await readValues({
        ...args,
        spreadsheetId: input.spreadsheetId,
        range: sheetRange(sheet.title!),
      });

      const keys = new Set(
        existing
          .filter((row) => index < Math.max(headers.length, row.length))
          .map((row) =>
            String(row[index] ?? '')
              .trim()
              .toLowerCase(),
          ),
      );

      rows = rows.filter((row, rowIndex) => {
        const original = input.data.format === 'columns' ? input.data.rows[rowIndex] : undefined;
        const value = original
          ? Array.isArray(original)
            ? original[index]
            : original[input.duplicateColumn!]
          : row[index];

        return value == null || !keys.has(String(value).trim().toLowerCase());
      });
    }

    if (!rows.length) return { insertedRows: 0, updates: {} };
    const { data } = await client.sheets.spreadsheets.values.append(
      {
        spreadsheetId: input.spreadsheetId,
        range: sheetRange(sheet.title!, 'A:A'),
        valueInputOption: input.valueInputOption,
        requestBody: { majorDimension: 'ROWS', values: rows },
      },
      requestOptions(req),
    );

    return { insertedRows: rows.length, updates: updateOutput.parse(data.updates ?? {}) };
  },
});
