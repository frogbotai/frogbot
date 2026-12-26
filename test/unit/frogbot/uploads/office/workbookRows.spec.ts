import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { limitText } from '../../../../../packages/frogbot/src/uploads/office/limitText.js';
import { officeText } from '../../../../../packages/frogbot/src/uploads/office/officeText.js';
import { xlsxText } from '../../../../../packages/frogbot/src/uploads/office/xlsxText.js';
import { checkOfficeZip } from '../../../../../packages/frogbot/src/uploads/office/zipGuard.js';
import { declareSize, xlsxFile } from '../../../../__helpers/shared/office.js';

const SHEET = 'xl/worksheets/sheet1.xml';

const STRINGS = 'xl/sharedStrings.xml';

const RELATIONSHIPS = 'xl/_rels/workbook.xml.rels';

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

const edit = ({
  bytes,
  name,
  change,
}: {
  bytes: Uint8Array;
  name: string;
  change: (xml: string) => string;
}) => {
  const files = unzipSync(bytes);

  files[name] = strToU8(change(strFromU8(files[name])));

  return zipSync(files);
};

const twoSheets = () =>
  xlsxFile({
    sheets: [
      { name: 'Orders', xml: longSheet() },
      {
        name: 'Last',
        xml: '<sheetData><row r="1"><c r="A1" t="s"><v>2500</v></c></row></sheetData>',
      },
    ],
    sharedStrings: strings(3_000),
    styles,
  });

const numbers = (count: number) =>
  `<sheetData>${Array.from({ length: count }, (_, index) => `<row r="${index + 1}"><c r="A${index + 1}"><v>1</v></c><c r="B${index + 1}"><v>2</v></c></row>`).join('')}</sheetData>`;

const emptyRows = (last: number) =>
  `<sheetData>${Array.from({ length: 1_001 }, (_, index) => `<row r="${index === 1_000 ? last : index + 1}"/>`).join('')}</sheetData>`;

const ROUNDS = 40;

const SECOND_SHEET = '<Relationship Id="rIdSheet2"';

const randomCells: ((reference: string, value: number) => string)[] = [
  (reference, value) => `<c r="${reference}"><v>${value}</v></c>`,
  (reference, value) => `<c r="${reference}" s="1"><v>${value}</v></c>`,
  (reference, value) => `<c r="${reference}" t="s"><v>${value}</v></c>`,
  (reference, value) => `<c r="${reference}" t="b"><v>${value % 2}</v></c>`,
  (reference) => `<c r="${reference}" t="e"><v>#N/A</v></c>`,
  (reference) => `<c r="${reference}" s="1"/>`,
  (reference) => `<c r="${reference}" t="inlineStr"><is><t> </t></is></c>`,
  (reference, value) => `<c r="${reference}" t="inlineStr"><is><t>é日😀 ${value}</t></is></c>`,
  (reference, value) => `<c r="${reference}" t="str"><f>A1&amp;"x"</f><v>${value}</v></c>`,
];

const blankCells: ((reference: string) => string)[] = [
  () => '',
  (reference) => `<c r="${reference}" s="1"/>`,
  (reference) => `<c r="${reference}" t="e"><v>#N/A</v></c>`,
  (reference) => `<c r="${reference}" t="inlineStr"><is><t> </t></is></c>`,
  (reference) => `<c r="${reference}" t="s"><v>0</v></c>`,
];

const randomOddities = ['<!-- </row> -->', '<row/>', '<row r="3"/>', '</sheetData>', 'text', ''];

function randomWorkbook(seed: number) {
  let state = seed;

  const random = (below: number) => {
    state = (state * 48_271) % 2_147_483_647;

    return state % below;
  };

  const randomSheet = () => {
    const count = 900 + random(400);
    const oddRow = random(3) === 0 ? random(count) : -1;
    const lastWithData = random(2) === 0 ? random(count) : count;
    let index = 0;

    const lines = Array.from({ length: count }, (_, position) => {
      index += random(50) === 0 ? 1 + random(4) : 1;

      const oddity = position === oddRow ? randomOddities[random(randomOddities.length)] : '';

      if (position > lastWithData) {
        const cell = blankCells[random(blankCells.length)](`AC${index}`);

        return `${oddity}<row r="${index}" ht="12">${cell}</row>`;
      }

      const cells = ['A', 'B', 'Z', 'AB']
        .filter(() => random(3) > 0)
        .map((column) =>
          randomCells[random(randomCells.length)](`${column}${index}`, random(1_500)),
        );

      return `${oddity}<row r="${index}">${cells.join('')}</row>`;
    });

    return `<sheetData>${lines.join('')}</sheetData>`;
  };

  return xlsxFile({
    sheets: [
      { name: 'One', xml: randomSheet() },
      { name: 'Two', xml: randomSheet() },
    ],
    sharedStrings: Array.from({ length: 1_500 }, (_, index) =>
      index === 0 || random(20) === 0 ? ' ' : `Text ${index}`,
    ),
    styles,
  });
}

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

  it('gives the same text as the whole workbook for random workbooks', async () => {
    let shortened = 0;

    for (let seed = 1; seed <= ROUNDS; seed++) {
      const bytes = randomWorkbook(seed);
      const short = await outcome(officeText({ bytes, filename, kind: 'xlsx' }));
      const whole = await outcome(
        xlsxText({ bytes, filename }).then((text) => limitText({ text, filename })),
      );

      expect(short, `seed ${seed}`).toBe(whole);

      const rowsLeft = await checkOfficeZip(bytes).then(
        (zip) => strFromU8(unzipSync(zip)[SHEET]).match(/<row /g)?.length ?? 0,
        () => 0,
      );

      if (rowsLeft === 1_001) shortened += 1;
    }

    expect(shortened).toBeGreaterThan(ROUNDS / 4);
  }, 60_000);

  it('refuses malformed strings that only later rows use', async () => {
    const files = unzipSync(workbook({ xml: longSheet() }));

    files[STRINGS] = strToU8(
      strFromU8(files[STRINGS]).replace(/<si><t[^>]*>Order 2000<\/t>/, '<si><t>Order <t </t>'),
    );

    const result = officeText({ bytes: zipSync(files), filename, kind: 'xlsx' });

    await expect(result).rejects.toMatchObject({ reason: 'invalid' });
  });

  it.each([
    ['a ">" in an attribute', (xml: string) => xml.replace(SECOND_SHEET, '$& Note="a>b"')],
    [
      '"Target=" in an attribute',
      (xml: string) => xml.replace(SECOND_SHEET, '$& Note="see Target="'),
    ],
    [
      'a prefix with a dash',
      (xml: string) =>
        xml
          .replace(/ xmlns="([^"]*)"/, '$& xmlns:a-b="$1"')
          .replace(SECOND_SHEET, '<a-b:Relationship Id="rIdSheet2"'),
    ],
  ])('reads every string of a sheet whose relationship has %s', async (_, change) => {
    const bytes = edit({ bytes: twoSheets(), name: RELATIONSHIPS, change });

    const short = await outcome(officeText({ bytes, filename, kind: 'xlsx' }));

    expect(short).toContain('Sheet "Last":\nOrder 2500');
    expect(short).toBe(await outcome(xlsxText({ bytes, filename })));
  });

  it('counts rows with the strings file the relationships name', async () => {
    const xml = `${numbers(2_999).replace('</sheetData>', '')}<row r="3000"><c r="A3000" t="s"><v>0</v></c></row></sheetData>`;
    const files = unzipSync(workbook({ xml, count: 1 }));

    files['xl/strings2.xml'] = files[STRINGS];
    files[STRINGS] = strToU8(strFromU8(files[STRINGS]).replace('Order 0', ' '));

    files[RELATIONSHIPS] = strToU8(
      strFromU8(files[RELATIONSHIPS])
        .replace('<Relationship Id="rIdSharedStrings"', '$& Note="a>b"')
        .replace('Target="sharedStrings.xml"', 'Target="strings2.xml"'),
    );

    const text = await outcome(officeText({ bytes: zipSync(files), filename, kind: 'xlsx' }));

    expect(text).toContain('showing the first 1,000 of 3,000 rows');
  });

  it('counts a reference before the rows toward the cell limit', async () => {
    const bytes = workbook({ xml: `<sheetPr r="1000000"/>${numbers(200_000)}` });

    const text = await outcome(officeText({ bytes, filename, kind: 'xlsx' }));

    expect(text).toBe('refused: too-large');
  });

  it.each([
    ['row tags', `<si><r><rPr>${'<row/>'.repeat(20_000)}</rPr><t>z</t></r></si>`.repeat(63)],
    ['a reference', '<si><t> r="1300000"</t></si>'],
  ])('counts %s in unused strings toward the cell limit', async (_, unused) => {
    const bytes = edit({
      bytes: workbook({ xml: longSheet() }),
      name: STRINGS,
      change: (xml) => xml.replace('</sst>', `${unused}</sst>`),
    });

    const text = await outcome(officeText({ bytes, filename, kind: 'xlsx' }));

    expect(text).toBe('refused: too-large');
  });

  it.each([1_180_000, 1_248_996, 1_248_997])(
    'gives a sheet of empty rows that ends at row %i the same size',
    async (last) => {
      const bytes = xlsxFile({
        sheets: [
          { name: 'Empty', xml: emptyRows(last) },
          { name: 'Orders', xml: '<sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>' },
        ],
      });

      const short = await outcome(officeText({ bytes, filename, kind: 'xlsx' }));
      const whole = await outcome(xlsxText({ bytes, filename }));

      expect(short).toBe(whole);
      expect(short).toBe(last === 1_248_997 ? 'refused: too-large' : 'Sheet "Orders":\n7');
    },
  );

  it.each([SHEET, STRINGS])(
    'refuses %s when it expands past the size it declares',
    async (name) => {
      const zip = declareSize({ zip: workbook({ xml: longSheet() }), name, bytes: 60_000 });

      await expect(checkOfficeZip(zip)).rejects.toMatchObject({ reason: 'too-large' });
    },
  );
});
