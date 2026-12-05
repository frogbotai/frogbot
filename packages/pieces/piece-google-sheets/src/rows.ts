import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from './define.js';
import {
  batch,
  batchOutput,
  cells,
  mapRows,
  readInput,
  readRows,
  readValues,
  requestOptions,
  rowNumber,
  rowOutput,
  rowValues,
  sheetInput,
  sheetRange,
  type SheetsArgs,
  updatedRow,
  updateOutput,
  valueInputOption,
  worksheet,
} from './shared.js';

const writeInput = sheetInput.extend({ values: rowValues, valueInputOption });
const writeOutput = z.object({ row: rowNumber, updates: updateOutput });

async function appendValues(args: SheetsArgs<z.output<typeof writeInput>>) {
  const sheet = await worksheet(args);
  const { data } = await args.client.sheets.spreadsheets.values.append(
    {
      spreadsheetId: args.input.spreadsheetId,
      range: sheetRange(sheet.title!, 'A:A'),
      valueInputOption: args.input.valueInputOption,
      requestBody: { majorDimension: 'ROWS', values: [cells(args.input.values)] },
    },
    requestOptions(args.req),
  );

  return {
    row: updatedRow(data.updates?.updatedRange),
    updates: updateOutput.parse(data.updates ?? {}),
  };
}

export const appendRow = defineAction({
  slug: 'appendRow',
  label: { en: 'Append row' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'added a row to Google Sheets'
      : `added ${calls.length} rows to Google Sheets`,
  description: 'Append a row using ordered values or column-letter keys.',
  input: writeInput,
  output: writeOutput,
  idempotent: false,
  run: appendValues,
});

const insertInput = writeInput.extend({
  afterRow: z.number().int().nonnegative().max(9_999_999).default(1),
});

export const insertRow = defineAction({
  slug: 'insertRow',
  label: { en: 'Insert row' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'inserted a row in Google Sheets'
      : `inserted ${calls.length} rows in Google Sheets`,
  description: 'Insert a row after a specified row, defaulting to just below the header.',
  input: insertInput,
  output: writeOutput,
  idempotent: false,
  async run(args) {
    const sheet = await worksheet(args);
    const row = args.input.afterRow + 1;

    await batch(args, [
      {
        insertDimension: {
          range: {
            sheetId: args.input.sheetId,
            dimension: 'ROWS',
            startIndex: row - 1,
            endIndex: row,
          },
          inheritFromBefore: row > 1,
        },
      },
    ]);

    const { data } = await args.client.sheets.spreadsheets.values.update(
      {
        spreadsheetId: args.input.spreadsheetId,
        range: sheetRange(sheet.title!, `${row}:${row}`),
        valueInputOption: args.input.valueInputOption,
        requestBody: { majorDimension: 'ROWS', values: [cells(args.input.values)] },
      },
      requestOptions(args.req),
    );

    return { row, updates: updateOutput.parse(data) };
  },
});

const updateInput = writeInput.extend({ row: rowNumber });
export const updateRow = defineAction({
  slug: 'updateRow',
  label: { en: 'Update row' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `updated row ${calls[0].input.row} in Google Sheets`
      : `updated ${calls.length} rows in Google Sheets`,
  description: 'Update a row; empty and null values leave existing cells unchanged.',
  input: updateInput,
  output: writeOutput,
  idempotent: true,
  async run(args) {
    const sheet = await worksheet(args);
    const { data } = await args.client.sheets.spreadsheets.values.update(
      {
        spreadsheetId: args.input.spreadsheetId,
        range: sheetRange(sheet.title!, `${args.input.row}:${args.input.row}`),
        valueInputOption: args.input.valueInputOption,
        requestBody: { majorDimension: 'ROWS', values: [cells(args.input.values, true)] },
      },
      requestOptions(args.req),
    );

    return { row: args.input.row, updates: updateOutput.parse(data) };
  },
});

const updatesInput = sheetInput.extend({
  rows: z.array(z.object({ row: rowNumber.optional(), values: rowValues })),
  valueInputOption,
});

export const updatesOutput = z
  .object({
    spreadsheetId: z.string().nullish(),
    totalUpdatedRows: z.number().nullish(),
    totalUpdatedCells: z.number().nullish(),
    responses: z.array(updateOutput).nullish(),
  })
  .passthrough();

export const updateRows = defineAction({
  slug: 'updateRows',
  label: { en: 'Update rows' },
  summary: ({ calls }) => {
    const rows = calls.reduce(
      (total, { input }) => total + input.rows.filter((row) => row.row != null).length,
      0,
    );

    if (rows === 0) return 'updated rows in Google Sheets';

    return rows === 1 ? 'updated a row in Google Sheets' : `updated ${rows} rows in Google Sheets`;
  },
  description:
    'Batch-update rows, skipping entries without a row number and leaving empty cells unchanged.',
  input: updatesInput,
  output: updatesOutput,
  idempotent: true,
  async run(args) {
    const rows = args.input.rows.filter((row) => row.row != null);
    if (!rows.length) return { totalUpdatedRows: 0, totalUpdatedCells: 0, responses: [] };
    const sheet = await worksheet(args);
    const { data } = await args.client.sheets.spreadsheets.values.batchUpdate(
      {
        spreadsheetId: args.input.spreadsheetId,
        requestBody: {
          valueInputOption: args.input.valueInputOption,
          data: rows.map((row) => ({
            range: sheetRange(sheet.title!, `${row.row}:${row.row}`),
            majorDimension: 'ROWS',
            values: [cells(row.values, true)],
          })),
        },
      },
      requestOptions(args.req),
    );

    return updatesOutput.parse(data);
  },
});

const deleteInput = sheetInput.extend({ row: rowNumber });
export const deleteRow = defineAction({
  slug: 'deleteRow',
  label: { en: 'Delete row' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `deleted row ${calls[0].input.row} from Google Sheets`
      : `deleted ${calls.length} rows from Google Sheets`,
  description: 'Delete a row and shift following rows upward.',
  input: deleteInput,
  output: batchOutput,
  idempotent: false,
  run: async (args) =>
    batchOutput.parse(
      await batch(args, [
        {
          deleteDimension: {
            range: {
              sheetId: args.input.sheetId,
              dimension: 'ROWS',
              startIndex: args.input.row - 1,
              endIndex: args.input.row,
            },
          },
        },
      ]),
    ),
});
const rowSelection = z.discriminatedUnion('mode', [
  z
    .object({ mode: z.literal('range'), startRow: rowNumber, endRow: rowNumber.optional() })
    .refine(
      (value) => value.endRow == null || value.endRow >= value.startRow,
      'End row must not precede start row.',
    ),
  z.object({ mode: z.literal('list'), rows: z.array(rowNumber).min(1) }),
]);

const deleteRowsInput = sheetInput.extend({ selection: rowSelection });
export const deleteRows = defineAction({
  slug: 'deleteRows',
  label: { en: 'Delete rows' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'deleted rows from Google Sheets'
      : `deleted rows from Google Sheets ${calls.length} times`,
  description: 'Delete a row range or distinct row numbers in descending order.',
  input: deleteRowsInput,
  output: z.object({
    deletedRanges: z.array(z.object({ startRow: rowNumber, endRow: rowNumber })),
    result: batchOutput,
  }),
  idempotent: false,
  async run(args) {
    const selection = args.input.selection;
    const ranges =
      selection.mode === 'range'
        ? [{ startRow: selection.startRow, endRow: selection.endRow ?? selection.startRow }]
        : [...new Set(selection.rows)]
            .sort((a, b) => b - a)
            .map((row) => ({ startRow: row, endRow: row }));

    return {
      deletedRanges: ranges,
      result: batchOutput.parse(
        await batch(
          args,
          ranges.map(({ startRow, endRow }) => ({
            deleteDimension: {
              range: {
                sheetId: args.input.sheetId,
                dimension: 'ROWS',
                startIndex: startRow - 1,
                endIndex: endRow,
              },
            },
          })),
        ),
      ),
    };
  },
});

const searchInput = readInput.extend({
  column: z
    .string()
    .regex(/^[A-Z]{1,3}$/)
    .default('A'),
  searchValue: z.string().default(''),
  exactMatch: z.boolean().default(false),
  startRow: rowNumber.default(1),
  limit: rowNumber.default(1),
});

async function searchRows(args: SheetsArgs<z.output<typeof searchInput>>) {
  const rows = await readRows(
    { ...args, input: { ...args.input, useHeaderNames: false } },
    args.input.startRow,
  );

  const { input } = args;
  const matches = rows
    .filter(
      ({ values }) =>
        input.searchValue === '' ||
        (input.exactMatch
          ? values[input.column] === input.searchValue
          : values[input.column]?.toLowerCase().includes(input.searchValue.toLowerCase())),
    )
    .slice(0, input.limit);

  if (!input.useHeaderNames || !matches.length) return matches;
  const sheet = await worksheet(args);
  const headers =
    (
      await readValues({
        ...args,
        spreadsheetId: input.spreadsheetId,
        range: sheetRange(sheet.title!, `${input.headerRow}:${input.headerRow}`),
      })
    )[0] ?? [];

  return matches.map(
    (row) =>
      mapRows({
        values: [Object.values(row.values)],
        startRow: row.row,
        headers,
        useHeaderNames: true,
      })[0],
  );
}

export const findRows = defineAction({
  slug: 'findRows',
  label: { en: 'Find rows' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `searched Google Sheets ${calls.length} times`;

    const { searchValue } = calls[0].input;

    return quoted(
      searchValue,
      (value) => `searched Google Sheets for ${value}`,
      'searched Google Sheets',
    );
  },
  description:
    'Find rows by exact case-sensitive equality or case-insensitive substring, preserving physical row numbers.',
  input: searchInput,
  output: z.array(rowOutput),
  idempotent: true,
  run: searchRows,
});

const findOrCreateInput = searchInput.extend({ values: rowValues, valueInputOption });
export const findOrCreateRow = defineAction({
  slug: 'findOrCreateRow',
  label: { en: 'Find or create row' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `found or added ${calls.length} Google Sheets rows`;

    const { searchValue } = calls[0].input;

    return quoted(
      searchValue,
      (value) => `found or added a Google Sheets row for ${value}`,
      'found or added a Google Sheets row',
    );
  },
  description: 'Return the first matching row, or append supplied values when no row matches.',
  input: findOrCreateInput,
  output: rowOutput.extend({ found: z.boolean(), created: z.boolean() }),
  idempotent: false,
  async run(args) {
    const [found] = await searchRows({ ...args, input: { ...args.input, limit: 1 } });
    if (found) return { ...found, found: true, created: false };
    const result = await appendValues(args);
    let headers: unknown[] = [];
    if (args.input.useHeaderNames) {
      const sheet = await worksheet(args);

      headers =
        (
          await readValues({
            ...args,
            spreadsheetId: args.input.spreadsheetId,
            range: sheetRange(sheet.title!, `${args.input.headerRow}:${args.input.headerRow}`),
          })
        )[0] ?? [];
    }

    return {
      ...mapRows({
        values: [cells(args.input.values)],
        startRow: result.row,
        headers,
        useHeaderNames: args.input.useHeaderNames,
      })[0],
      found: false,
      created: true,
    };
  },
});

const getRowInput = readInput.extend({ row: rowNumber });
export const getRow = defineAction({
  slug: 'getRow',
  label: { en: 'Get row' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `got row ${calls[0].input.row} from Google Sheets`
      : `got ${calls.length} rows from Google Sheets`,
  description:
    'Read one physical row, returning found=false when it is beyond the populated range.',
  input: getRowInput,
  output: z.union([
    rowOutput.extend({ found: z.literal(true) }),
    z.object({ found: z.literal(false), row: z.null() }),
  ]),
  idempotent: true,
  async run(args) {
    const [row] = await readRows(args, args.input.row, args.input.row);

    return row ? { found: true as const, ...row } : { found: false as const, row: null };
  },
});
const getRowsInput = readInput.extend({ skipHeaders: z.boolean().default(false) });
export const getRows = defineAction({
  slug: 'getRows',
  label: { en: 'Get rows' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got rows from Google Sheets'
      : `got rows from Google Sheets ${calls.length} times`,
  description: 'Read all populated rows, optionally skipping the header and preceding rows.',
  input: getRowsInput,
  output: z.array(rowOutput),
  idempotent: true,
  run: (args) => readRows(args, args.input.skipHeaders ? args.input.headerRow + 1 : 1),
});
