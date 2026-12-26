import { drive, type drive_v3 } from '@googleapis/drive';
import { auth as google, sheets, type sheets_v4 } from '@googleapis/sheets';
import type { PieceRunArgs } from 'frogbot/pieces';
import type { z } from 'zod';

import { googleSheetsAuth } from './config.js';
import type { sheetInput } from './schemas.js';

export type GoogleSheetsClient = {
  auth: InstanceType<typeof google.OAuth2>;
  sheets: sheets_v4.Sheets;
  drive: drive_v3.Drive;
};

export type SheetsArgs<T> = PieceRunArgs<T, object, GoogleSheetsClient>;

export function createGoogleSheetsClient({ auth }: { auth: unknown }): GoogleSheetsClient {
  const credential = googleSheetsAuth.parse(auth);
  const oauth = new google.OAuth2();
  oauth.setCredentials({ access_token: credential.accessToken });

  return {
    auth: oauth,
    sheets: sheets({ version: 'v4', auth: oauth, universeDomain: 'googleapis.com' }),
    drive: drive({ version: 'v3', auth: oauth, universeDomain: 'googleapis.com' }),
  };
}

export function requestOptions(signal?: AbortSignal) {
  signal?.throwIfAborted();

  return { signal, redirect: 'error' as const, maxRedirects: 0, retry: false };
}

export async function worksheet({
  client,
  signal,
  input,
}: SheetsArgs<z.output<typeof sheetInput>>) {
  const { data } = await client.sheets.spreadsheets.get(
    { spreadsheetId: input.spreadsheetId, fields: 'sheets.properties' },
    requestOptions(signal),
  );

  const result = data.sheets?.find(
    (sheet) => sheet.properties?.sheetId === input.sheetId,
  )?.properties;

  if (!result?.title) {
    throw new Error(
      `Worksheet ${input.sheetId} not found in spreadsheet '${input.spreadsheetId}'.`,
    );
  }

  return result;
}

export async function readValues({
  client,
  signal,
  spreadsheetId,
  range,
}: {
  client: GoogleSheetsClient;
  signal?: AbortSignal;
  spreadsheetId: string;
  range: string;
}) {
  return (
    (await client.sheets.spreadsheets.values.get({ spreadsheetId, range }, requestOptions(signal)))
      .data.values ?? []
  );
}

export async function batch(
  args: SheetsArgs<{ spreadsheetId: string }>,
  requests: sheets_v4.Schema$Request[],
) {
  return (
    await args.client.sheets.spreadsheets.batchUpdate(
      { spreadsheetId: args.input.spreadsheetId, requestBody: { requests } },
      requestOptions(args.signal),
    )
  ).data;
}
