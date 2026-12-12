import type { FrogBotRequest } from 'frogbot';
import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';

vi.mock('../../../packages/frogbot/src/getFrogBot.js', () => ({
  createDefaultRequest: vi.fn(),
}));

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import {
  pieceFactoryDefinition,
  pieceInstanceTools,
} from '../../../packages/frogbot/src/pieces/definePiece.js';
import { loadFile } from '../../../packages/pieces/piece-csv/src/files.js';
import { createCsv } from '../../../packages/pieces/piece-csv/src/index.js';

const csv = createCsv();

function excelRequest(bytes?: Uint8Array | string) {
  const findByID = vi.fn().mockResolvedValue({
    id: 'workbook',
    url: '/files/workbook.xlsx',
    filename: 'workbook.xlsx',
  });

  const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) =>
    bytes !== undefined && doc.id === 'workbook'
      ? new Response(typeof bytes === 'string' ? bytes : new Uint8Array(bytes))
      : undefined;

  const req: FrogBotRequest = {
    headers: new Headers({ authorization: 'Bearer test', cookie: 'session=test' }),
    url: 'https://app.test/api',
    frogbot: {
      config: {
        files: { slug: 'files' },
        _internal: {
          payloadConfig: Promise.resolve({
            serverURL: 'https://app.test',
            collections: [{ slug: 'files', upload: { handlers: [storageHandler] } }],
          }),
        },
      },
      findByID,
      createRequest: () => Promise.resolve(req),
    },
  } as unknown as FrogBotRequest;

  return { req, findByID };
}

describe('csv', () => {
  it('declares every registered action with semantic names', () => {
    const definition = pieceFactoryDefinition(createCsv);

    expect(definition.actions.map(({ slug }) => slug)).toEqual([
      'convertCsvToJson',
      'convertJsonToCsv',
      'convertExcelToCsv',
    ]);
    expect(pieceInstanceTools(csv)?.map(({ slug }) => slug)).toEqual([
      'csv_convertCsvToJson',
      'csv_convertJsonToCsv',
      'csv_convertExcelToCsv',
    ]);
    expect(Object.keys(csv.triggers)).toEqual([]);
  });

  it('converts CSV rows with and without headers', async () => {
    const withHeaders = await csv.convertCsvToJson({
      input: { csvText: 'name\tage\nFrogBot\t2', hasHeaders: true, delimiter: '\t' },
      req: {} as never,
    });

    const withoutHeaders = await csv.convertCsvToJson({
      input: { csvText: 'FrogBot,2', hasHeaders: false, delimiter: ',' },
      req: {} as never,
    });

    expect(withHeaders).toEqual([{ name: 'FrogBot', age: '2' }]);
    expect(withoutHeaders).toEqual([['FrogBot', '2']]);
  });

  it('flattens nested JSON and writes the selected delimiter', async () => {
    const result = await csv.convertJsonToCsv({
      input: {
        jsonArray: [{ name: 'FrogBot', address: { city: 'Pond' } }],
        delimiter: '\t',
      },
      req: {} as never,
    });

    expect(result).toBe('name\taddress.city\nFrogBot\tPond\n');
  });

  it('loads a workbook and converts the selected sheet', async () => {
    const workbook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['name', 'age'],
        ['FrogBot', 2],
      ]),
      'Frogs',
    );

    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['ignored']]), 'Other');

    const data = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const { req, findByID } = excelRequest(new Uint8Array(data));
    const fetch = vi.fn();

    vi.stubGlobal('fetch', fetch);

    const result = await csv.convertExcelToCsv({
      input: { fileId: 'workbook', sheetName: ' Frogs ', delimiter: ';' },
      req,
    });

    expect(result).toEqual({
      csv: 'name;age\nFrogBot;2',
      sheetName: 'Frogs',
      availableSheets: ['Frogs', 'Other'],
    });
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', id: 'workbook', overrideAccess: false }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports a file storage cannot read', async () => {
    const { req, findByID } = excelRequest();

    await expect(loadFile(req, 'workbook', false)).rejects.toThrow(
      "File 'file:workbook' is unavailable.",
    );
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'workbook', req, overrideAccess: false }),
    );
  });

  it('rejects content that is not an Excel workbook', async () => {
    const { req } = excelRequest('not excel');

    await expect(
      csv.convertExcelToCsv({ input: { fileId: 'workbook', delimiter: ',' }, req }),
    ).rejects.toThrow('does not appear to be a valid Excel file');
  });
});
