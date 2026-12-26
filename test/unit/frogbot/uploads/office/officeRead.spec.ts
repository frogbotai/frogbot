import { unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import mammoth from '../../../../../packages/frogbot/node_modules/mammoth/lib/index.js';
import { readOffice } from '../../../../../packages/frogbot/src/uploads/office/officeRead.js';
import type * as SheetGuardModule from '../../../../../packages/frogbot/src/uploads/office/sheetGuard.js';
import { checkSheetSize } from '../../../../../packages/frogbot/src/uploads/office/sheetGuard.js';
import type * as XlsxTextModule from '../../../../../packages/frogbot/src/uploads/office/xlsxText.js';
import { xlsxText } from '../../../../../packages/frogbot/src/uploads/office/xlsxText.js';
import {
  docxFile,
  sharedDataEntries,
  withCommentDirectory,
  xlsxFile,
  zipBomb,
} from '../../../../__helpers/shared/office.js';

vi.mock(
  '../../../../../packages/frogbot/src/uploads/office/xlsxText.js',
  async (importOriginal) => {
    const actual = await importOriginal<typeof XlsxTextModule>();

    return { ...actual, xlsxText: vi.fn(actual.xlsxText) };
  },
);

vi.mock(
  '../../../../../packages/frogbot/src/uploads/office/sheetGuard.js',
  async (importOriginal) => {
    const actual = await importOriginal<typeof SheetGuardModule>();

    return { ...actual, checkSheetSize: vi.fn(actual.checkSheetSize) };
  },
);

const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

const text = (ref: string, value: string) =>
  `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;

const sheet = (values: string[]) =>
  `<sheetData>${values.map((value, index) => `<row r="${index + 1}">${text(`A${index + 1}`, value)}</row>`).join('')}</sheetData>`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readOffice', () => {
  it('gives the Word reader a new archive holding only the checked entries', async () => {
    const convertToHtml = vi.spyOn(mammoth, 'convertToHtml');
    const hidden = docxFile({ body: paragraph('Hidden') });
    const document = withCommentDirectory({ zip: docxFile({ body: paragraph('Listed') }), hidden });

    const result = await readOffice({ bytes: document, filename: 'report.docx', kind: 'docx' });

    const [input] = convertToHtml.mock.lastCall as [{ buffer: Buffer }];

    expect(result).toEqual({ text: 'Hidden' });
    expect(Buffer.compare(input.buffer, document)).not.toBe(0);
    expect(unzipSync(input.buffer)).toEqual(unzipSync(hidden));
  });

  it('gives the Excel reader and its sheet check a new archive holding only the checked entries', async () => {
    const hidden = xlsxFile({ sheets: [{ name: 'Q1', xml: sheet(['Hidden']) }] });

    const workbook = withCommentDirectory({
      zip: xlsxFile({ sheets: [{ name: 'Q1', xml: sheet(['Listed']) }] }),
      hidden,
    });

    const result = await readOffice({ bytes: workbook, filename: 'budget.xlsx', kind: 'xlsx' });

    const [{ bytes }] = vi.mocked(xlsxText).mock.lastCall!;
    const [checked] = vi.mocked(checkSheetSize).mock.lastCall!;

    expect(result).toEqual({ text: 'Sheet "Q1":\nHidden' });
    expect(Buffer.compare(bytes, workbook)).not.toBe(0);
    expect(checked).toBe(bytes);
    expect(unzipSync(bytes)).toEqual(unzipSync(hidden));
  });

  it('refuses a zip bomb before Word parsing starts', async () => {
    const convertToHtml = vi.spyOn(mammoth, 'convertToHtml');

    const result = await readOffice({ bytes: zipBomb(), filename: 'report.docx', kind: 'docx' });

    expect(result).toEqual({ error: 'too-large' });
    expect(convertToHtml).not.toHaveBeenCalled();
  });

  it('refuses a zip bomb before Excel parsing starts', async () => {
    const bomb = zipBomb({ path: 'xl/worksheets/sheet1.xml', declaredBytes: 1_000 });

    const result = await readOffice({ bytes: bomb, filename: 'budget.xlsx', kind: 'xlsx' });

    expect(result).toEqual({ error: 'too-large' });
  });

  it('refuses a workbook whose entries share stored data before Excel parsing starts', async () => {
    const workbook = unzipSync(xlsxFile({ sheets: [{ name: 'Q1', xml: sheet(['Region']) }] }));

    const zip = zipSync({
      ...workbook,
      'xl/padding.xml': [new Uint8Array(1_000_000).fill(0x20), { level: 0 }],
    });

    const shared = sharedDataEntries({ zip, name: 'xl/padding.xml', copies: 200 });

    const result = await readOffice({ bytes: shared, filename: 'budget.xlsx', kind: 'xlsx' });

    expect(result).toEqual({ error: 'too-large' });
  });

  it('reports an unexpected converter failure as an invalid file', async () => {
    vi.spyOn(mammoth, 'convertToHtml').mockResolvedValue({
      get value(): string {
        throw new TypeError('converter returned no value');
      },
      messages: [],
    });

    const document = docxFile({ body: paragraph('Hello') });

    const result = await readOffice({ bytes: document, filename: 'report.docx', kind: 'docx' });

    expect(result).toEqual({ error: 'invalid', cause: expect.any(TypeError) });
  });
});
