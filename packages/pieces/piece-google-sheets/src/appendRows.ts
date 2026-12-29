import { parse } from 'csv-parse/sync';
import { z } from 'zod';

import { readValues, requestOptions, worksheet } from './client.js';
import { cells, columnIndex, sheetRange } from './columns.js';
import { defineAction } from './define.js';
import { readHeaders } from './readRows.js';
import { updatesOutput } from './rows.js';
import { rowNumber, rowValues, sheetInput, updateOutput, valueInputOption } from './schemas.js';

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
    'Append CSV, JSON, or column-keyed rows; optionally overwrite data or exclude keys already in the worksheet. Rows with a blank key are always added.',
  input: appendRowsInput,
  output: z.object({
    insertedRows: z.number().int().nonnegative(),
    updates: updateOutput.or(updatesOutput),
    clearedRanges: z.array(z.string()).optional(),
  }),
  idempotent: false,
  async run(args) {
    const { input, client, signal } = args;
    const sheet = await worksheet(args);
    const headers = (await readHeaders(args, sheet.title!)).map(String);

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
            range: sheetRange(sheet.title!, `${input.headerRow}:${input.headerRow}`),
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: [headers] },
          },
          requestOptions(signal),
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
                requestOptions(signal),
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
                requestOptions(signal),
              )
            ).data.clearedRanges ?? [])
          : [];

      return { insertedRows: rows.length, updates, clearedRanges };
    }

    if (input.duplicateColumn) {
      const index = columnIndex(input.duplicateColumn);
      const key = (row: unknown[]) =>
        String(row[index] ?? '')
          .trim()
          .toLowerCase();

      const existing = await readValues({
        ...args,
        spreadsheetId: input.spreadsheetId,
        range: sheetRange(sheet.title!),
      });

      const keys = new Set(existing.map(key));

      rows = rows.filter((row) => !key(row) || !keys.has(key(row)));
    }

    if (!rows.length) return { insertedRows: 0, updates: {} };
    const { data } = await client.sheets.spreadsheets.values.append(
      {
        spreadsheetId: input.spreadsheetId,
        range: sheetRange(sheet.title!, 'A:A'),
        valueInputOption: input.valueInputOption,
        requestBody: { majorDimension: 'ROWS', values: rows },
      },
      requestOptions(signal),
    );

    return { insertedRows: rows.length, updates: updateOutput.parse(data.updates ?? {}) };
  },
});
