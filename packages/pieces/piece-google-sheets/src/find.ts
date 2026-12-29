import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { requestOptions, worksheet } from './client.js';
import { sheetRange } from './columns.js';
import { defineAction } from './define.js';
import { sheetInput, worksheetOutput } from './schemas.js';
import { spreadsheetOutput } from './worksheets.js';

const readRangeInput = sheetInput.extend({
  range: z
    .string()
    .regex(
      /^(?:\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?|\$?[A-Z]+:\$?[A-Z]+|\d+:\d+|\$?[A-Z]+\$?\d+:\$?[A-Z]+)$/,
    )
    .optional(),
  majorDimension: z.enum(['ROWS', 'COLUMNS']).default('ROWS'),
  valueRenderOption: z
    .enum(['FORMATTED_VALUE', 'UNFORMATTED_VALUE', 'FORMULA'])
    .default('FORMATTED_VALUE'),
});

export const readRange = defineAction({
  slug: 'readRange',
  label: { en: 'Read range' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `read ${calls.length} Google Sheets ranges`;

    const { range } = calls[0].input;

    return quoted(
      range,
      (cells) => `read range ${cells} from Google Sheets`,
      'read a Google Sheets worksheet',
    );
  },
  description: 'Read a worksheet-local A1 range, with row/column orientation and value rendering.',
  input: readRangeInput,
  output: z.object({
    range: z.string(),
    majorDimension: z.enum(['ROWS', 'COLUMNS']),
    values: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))),
  }),
  idempotent: true,
  async run(args) {
    const sheet = await worksheet(args);
    const range = sheetRange(sheet.title!, args.input.range);
    const { data } = await args.client.sheets.spreadsheets.values.get(
      {
        spreadsheetId: args.input.spreadsheetId,
        range,
        majorDimension: args.input.majorDimension,
        valueRenderOption: args.input.valueRenderOption,
      },
      requestOptions(args.signal),
    );

    return {
      range: data.range ?? range,
      majorDimension: args.input.majorDimension,
      values: data.values ?? [],
    };
  },
});

const findSpreadsheetInput = z.object({
  name: z.string().min(1),
  exactMatch: z.boolean().default(false),
  includeSharedDrives: z.boolean().default(false),
});

export const findSpreadsheets = defineAction({
  slug: 'findSpreadsheets',
  label: { en: 'Find spreadsheets' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `searched for spreadsheet ${name} in Google Sheets`,
          'searched for a spreadsheet in Google Sheets',
        )
      : `searched for ${calls.length} Google Sheets spreadsheets`,
  description: 'Find spreadsheets by exact or partial name across all result pages.',
  input: findSpreadsheetInput,
  output: z.object({ found: z.boolean(), spreadsheets: z.array(spreadsheetOutput) }),
  idempotent: true,
  async run({ client, input, signal }) {
    const spreadsheets = [];
    let pageToken: string | undefined;
    const seen = new Set<string>();

    do {
      const name = input.name.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
      const { data } = await client.drive.files.list(
        {
          q: `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and name ${input.exactMatch ? '=' : 'contains'} '${name}'`,
          supportsAllDrives: true,
          includeItemsFromAllDrives: input.includeSharedDrives,
          corpora: input.includeSharedDrives ? 'allDrives' : 'user',
          fields: 'files(id,name,webViewLink,createdTime,modifiedTime),nextPageToken',
          pageSize: 1000,
          pageToken,
        },
        requestOptions(signal),
      );

      spreadsheets.push(...z.array(spreadsheetOutput).parse(data.files ?? []));
      pageToken = data.nextPageToken ?? undefined;
      if (pageToken && seen.has(pageToken)) {
        throw new Error('Google Drive returned a repeated pagination token.');
      }

      if (pageToken) seen.add(pageToken);
    } while (pageToken);

    return { found: spreadsheets.length > 0, spreadsheets };
  },
});
const findWorksheetInput = z.object({
  spreadsheetId: z.string().min(1),
  title: z.string(),
  exactMatch: z.boolean().default(false),
});

export const findWorksheets = defineAction({
  slug: 'findWorksheets',
  label: { en: 'Find worksheets' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `searched for ${calls.length} Google Sheets worksheets`;

    const { title } = calls[0].input;

    return quoted(
      title,
      (name) => `searched for worksheet ${name} in Google Sheets`,
      'listed Google Sheets worksheets',
    );
  },
  description: 'Find worksheet properties by exact or partial title.',
  input: findWorksheetInput,
  output: z.object({ found: z.boolean(), worksheets: z.array(worksheetOutput) }),
  idempotent: true,
  async run({ client, signal, input }) {
    const { data } = await client.sheets.spreadsheets.get(
      { spreadsheetId: input.spreadsheetId, fields: 'sheets.properties' },
      requestOptions(signal),
    );

    const worksheets = (data.sheets ?? []).flatMap((sheet) =>
      sheet.properties?.title != null &&
      (input.exactMatch
        ? sheet.properties.title === input.title
        : sheet.properties.title.includes(input.title))
        ? [sheet.properties]
        : [],
    );

    return { found: worksheets.length > 0, worksheets: z.array(worksheetOutput).parse(worksheets) };
  },
});
