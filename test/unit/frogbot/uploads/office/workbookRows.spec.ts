import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { officeText } from '../../../../../packages/frogbot/src/uploads/office/officeText.js';
import { xlsxText } from '../../../../../packages/frogbot/src/uploads/office/xlsxText.js';
import { checkOfficeZip } from '../../../../../packages/frogbot/src/uploads/office/zipGuard.js';
import { declareSize, xlsxFile } from '../../../../__helpers/shared/office.js';

const SHEET = 'xl/worksheets/sheet1.xml';

const STRINGS = 'xl/sharedStrings.xml';

const filename = 'orders.xlsx';

const styles = '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs>';

const row = (index: number) =>
  `<row r="${index}"><c r="A${index}" t="s"><v>${index - 1}</v></c><c r="B${index}"><v>${index}</v></c></row>`;

const rows = (count: number) => Array.from({ length: count }, (_, index) => row(index + 1));

const strings = (count: number) => Array.from({ length: count }, (_, index) => `Order ${index}`);

const workbook = ({ xml, count = 3_000 }: { xml: string; count?: number }) =>
  xlsxFile({ sheets: [{ name: 'Orders', xml }], sharedStrings: strings(count), styles });

const longSheet = (extra = '') => `<sheetData>${rows(3_000).join('')}${extra}</sheetData>`;

const replaceRow = (index: number, xml: string) =>
  `<sheetData>${rows(3_000)
    .with(index - 1, xml)
    .join('')}</sheetData>`;

const outcome = (result: Promise<string>) =>
  result.catch((error: { reason?: string }) => `refused: ${error.reason}`);

describe('shortWorkbook', () => {
  it('unpacks only the shown rows and the strings they use', async () => {
    const files = unzipSync(await checkOfficeZip(workbook({ xml: longSheet() })));

    expect(strFromU8(files[SHEET]).match(/<row /g)).toHaveLength(1_001);
    expect(strFromU8(files[STRINGS]).match(/<si>/g)).toHaveLength(1_000);
  });

  it('keeps a workbook of 1,000 rows as it is', async () => {
    const bytes = workbook({ xml: `<sheetData>${rows(1_000).join('')}</sheetData>`, count: 1_000 });

    expect(unzipSync(await checkOfficeZip(bytes))).toEqual(unzipSync(bytes));
  });

  it.each([
    ['a long sheet', longSheet()],
    ['a wider row past the cut', longSheet('<row r="3001"><c r="AC3001"><v>1</v></c></row>')],
    ['a gap past the cut', longSheet('<row r="9000"><c r="A9000" s="1"><v>1</v></c></row>')],
    ['formatted rows with no data', longSheet('<row r="3001"/><row r="3002"><c r="Z3002"/></row>')],
    ['rows out of order', replaceRow(2_000, row(5))],
    ['a row without a number', replaceRow(2_000, '<row><c r="A2000"><v>1</v></c></row>')],
    ['a comment with row tags', replaceRow(2_000, '<!-- </row></sheetData> -->')],
    [
      'CDATA with row tags',
      replaceRow(
        2_000,
        '<row r="2000"><c r="A2000" t="inlineStr"><is><t><![CDATA[</row>]]></t></is></c></row>',
      ),
    ],
    [
      'an unknown string',
      replaceRow(2_000, '<row r="2000"><c r="A2000" t="s"><v>9999</v></c></row>'),
    ],
    ['an unknown style', replaceRow(2_000, '<row r="2000"><c r="A2000" s="9"><v>1</v></c></row>')],
    ['a tag left open', replaceRow(2_000, '<row r="2000"><c r="A2000"><v>1</v>')],
    ['a cell past the size limit', longSheet('<row r="3001"><c r="XFD3001"/></row>')],
    [
      'merged cells and rows after the data',
      `${longSheet()}<mergeCells count="1"><mergeCell ref="A5:B5"/></mergeCells><row r="3001"/>`,
    ],
    ['prefixed tags', longSheet().replace(/<(\/?)(\w)/g, '<$1x:$2')],
  ])('gives the same text as the whole workbook for %s', async (_, xml) => {
    const bytes = workbook({ xml });

    const short = await outcome(officeText({ bytes, filename, kind: 'xlsx' }));
    const whole = await outcome(xlsxText({ bytes, filename }));

    expect(short).toBe(whole);
  });

  it('refuses malformed strings that only later rows use', async () => {
    const files = unzipSync(workbook({ xml: longSheet() }));

    files[STRINGS] = strToU8(
      strFromU8(files[STRINGS]).replace(/<si><t[^>]*>Order 2000<\/t>/, '<si><t>Order <t </t>'),
    );

    const result = officeText({ bytes: zipSync(files), filename, kind: 'xlsx' });

    await expect(result).rejects.toMatchObject({ reason: 'invalid' });
  });

  it.each([SHEET, STRINGS])(
    'refuses %s when it expands past the size it declares',
    async (name) => {
      const zip = declareSize({ zip: workbook({ xml: longSheet() }), name, bytes: 60_000 });

      await expect(checkOfficeZip(zip)).rejects.toMatchObject({ reason: 'too-large' });
    },
  );
});
