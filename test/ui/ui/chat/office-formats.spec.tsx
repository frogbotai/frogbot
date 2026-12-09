import { render, screen, within } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { coreFileViewers } from '../../../../packages/ui/src/chat/panel/core-viewers';
import { FileView } from '../../../../packages/ui/src/chat/panel/file-view';
import { fileMediaType } from '../../../../packages/ui/src/chat/panel/file-viewers';
import { formatNumber } from '../../../../packages/ui/src/chat/panel/viewers/excel-format';
import {
  columnName,
  formatCell,
  readWorkbook,
  trimSheet,
} from '../../../../packages/ui/src/chat/panel/viewers/excel-read';
import { sanitizeOfficeHtml } from '../../../../packages/ui/src/chat/panel/viewers/office-html';
import { readOffice } from '../../../../packages/ui/src/chat/panel/viewers/office-read';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function style(id: string, name: string) {
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/></w:style>`;
}

function docx(body: string): Uint8Array<ArrayBuffer> {
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `<?xml version="1.0"?><w:styles ${W}>${style('Title', 'Title')}${style('Heading2', 'heading 2')}${style('Quote', 'Quote')}${style('Caption', 'Caption')}</w:styles>`,
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  };

  return new Uint8Array(
    zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))),
  );
}

function paragraph(text: string, properties = '') {
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
}

function cellXml(text: string, properties = '') {
  return `<w:tc>${properties ? `<w:tcPr>${properties}</w:tcPr>` : ''}${paragraph(text)}</w:tc>`;
}

function show(bytes: Uint8Array<ArrayBuffer>, name: string, mediaType: string) {
  const blob = new Blob([bytes], { type: mediaType });
  const file = { blob, mediaType: fileMediaType({ mediaType, name }), name, url: `blob:${name}` };

  return render(<FileView file={file} viewers={coreFileViewers} />);
}

function oleFile(streams: string[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(512 * 3);
  const view = new DataView(bytes.buffer);

  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  view.setUint16(0x1e, 9, true);
  view.setUint32(0x30, 0, true);
  view.setUint32(0x44, 0xfffffffe, true);

  for (let index = 0; index < 109; index += 1) view.setUint32(0x4c + index * 4, 0xffffffff, true);

  view.setUint32(0x4c, 1, true);

  streams.forEach((name, index) => {
    const entry = 512 + index * 128;

    for (let at = 0; at < name.length; at += 1) {
      view.setUint16(entry + at * 2, name.charCodeAt(at), true);
    }

    view.setUint16(entry + 0x40, (name.length + 1) * 2, true);
    view.setUint8(entry + 0x42, 2);
  });

  view.setUint32(1024, 0xfffffffe, true);
  view.setUint32(1028, 0xfffffffd, true);

  return bytes;
}

describe('Word documents as a styled page', () => {
  it('maps titles, headings, quotes, captions, alignment and table spans to page markup', async () => {
    const result = await readOffice({
      kind: 'word',
      buffer: docx(
        [
          paragraph('Launch plan', '<w:pStyle w:val="Title"/>'),
          paragraph('Goals', '<w:pStyle w:val="Heading2"/>'),
          paragraph('Centered line', '<w:jc w:val="center"/>'),
          paragraph('Be bold.', '<w:pStyle w:val="Quote"/>'),
          `<w:tbl><w:tr>${cellXml('Wide', '<w:gridSpan w:val="2"/>')}</w:tr><w:tr>${cellXml('a')}${cellXml('b')}</w:tr></w:tbl>`,
          paragraph('Figure 1. Growth', '<w:pStyle w:val="Caption"/>'),
        ].join(''),
      ).buffer,
    });

    const html = 'html' in result ? sanitizeOfficeHtml(result.html) : '';
    const page = document.createElement('div');

    page.innerHTML = html;

    expect(page.querySelector('h1.docx-title')?.textContent).toBe('Launch plan');
    expect(page.querySelector('h2')?.textContent).toBe('Goals');
    expect(page.querySelector('p.docx-align-center')?.textContent).toBe('Centered line');
    expect(page.querySelector('blockquote p')?.textContent).toBe('Be bold.');
    expect(page.querySelector('p.docx-caption')?.textContent).toBe('Figure 1. Growth');
    expect(page.querySelector('div.docx-table > table td')?.getAttribute('colspan')).toBe('2');
  });

  it('shows the document as a page under its name', async () => {
    show(docx(paragraph('Launch plan', '<w:pStyle w:val="Title"/>')), 'plan.docx', DOCX);

    const page = await screen.findByRole('article', { name: 'plan.docx' });

    expect(within(page).getByRole('heading', { level: 1, name: 'Launch plan' })).toBeTruthy();
    expect(page.closest('.fb-file-view__desk')).toBeTruthy();
  });

  it('keeps only the style map classes and sane table spans', () => {
    const html = sanitizeOfficeHtml(
      '<p class="docx-caption evil">a</p><p class="docx-align-right">b</p><table><tr><td colspan="9999" rowspan="2" style="color:red">c</td></tr></table>',
    );

    expect(html).toContain('<p>a</p>');
    expect(html).toContain('<p class="docx-align-right">b</p>');
    expect(html).toContain('<td rowspan="2">c</td>');
    expect(html).not.toContain('style=');
    expect(html).not.toContain('9999');
  });
});

describe('Excel cells and sheets', () => {
  it('names columns as Excel does', () => {
    expect([1, 2, 26, 27, 52, 703].map(columnName)).toEqual(['A', 'B', 'Z', 'AA', 'AZ', 'AAA']);
  });

  it('formats dates in the locale without shifting them, numbers without float noise, booleans as Excel', () => {
    const day = new Date(Date.UTC(2026, 0, 5));
    const moment = new Date(Date.UTC(2026, 0, 5, 14, 30));

    expect(formatCell(day)).toEqual([
      new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(day),
      'd',
    ]);
    expect(formatCell(moment)[0]).toBe(
      new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      }).format(moment),
    );
    expect(formatCell(day)[0]).not.toContain('T00:00');
    expect(formatCell(0.1 + 0.2)).toEqual(['0.3', 'n']);
    expect(formatCell(2026)).toEqual(['2026', 'n']);
    expect(formatCell(true)).toEqual(['TRUE', 'b']);
    expect(formatCell(null)).toEqual(['', 's']);
    expect(formatCell('Ada')).toEqual(['Ada', 's']);
  });

  it("cuts a sheet's XML to its first rows and columns before parsing, and says how big it was", () => {
    const rows = Array.from(
      { length: 5 },
      (_, row) =>
        `<row r="${row + 1}" spans="1:3"><c r="A${row + 1}"><v>1</v></c><c r="C${row + 1}"><v>3</v></c></row>`,
    ).join('');

    const { totalColumns, totalRows, xml } = trimSheet(
      `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
      { columns: 2, rows: 3 },
    );

    expect({ totalColumns, totalRows }).toEqual({ totalColumns: 3, totalRows: 5 });
    expect(xml).toContain('r="A3"');
    expect(xml).not.toContain('r="A4"');
    expect(xml).not.toContain('r="C1"');
    expect(xml).toMatch(/<\/sheetData><\/worksheet>$/);
  });
});

describe('older and password-protected Office files', () => {
  it('says a password-protected Word file is protected and offers Download', async () => {
    show(oleFile(['EncryptionInfo', 'EncryptedPackage']), 'secret.docx', DOCX);

    expect(
      await screen.findByText('This file is password-protected. Download it to open it.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('says an older file under an Office name is an older format', async () => {
    show(oleFile(['WordDocument']), 'renamed.docx', DOCX);

    expect(await screen.findByText(/This is an older Office format/)).toBeTruthy();
  });

  it.each([
    ['old.doc', 'application/msword'],
    ['old.xls', ''],
    ['old.ppt', 'application/octet-stream'],
  ])('tells how to preview %s and offers Download', async (name, type) => {
    show(oleFile(['WordDocument']), name, type);

    expect(
      await screen.findByText(
        'This is an older Office format. Save it as .docx, .xlsx, or .pptx to preview it, or download it to open locally.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it.each([
    ['old-deck-2003.ppt', 'WordDocument'],
    ['old-memo.doc', 'WordDocument'],
    ['old-model.xls', 'Workbook'],
    ['no-extension', 'WordDocument'],
  ])(
    'reads %s sniffed as application/x-cfb as an older Office file, with Download',
    async (name, stream) => {
      show(oleFile([stream]), name, 'application/x-cfb');

      expect(await screen.findByText(/This is an older Office format/)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
    },
  );

  it('says a password-protected .xlsx sniffed as application/x-cfb is protected', async () => {
    show(oleFile(['EncryptionInfo', 'EncryptedPackage']), 'locked.xlsx', 'application/x-cfb');

    expect(
      await screen.findByText('This file is password-protected. Download it to open it.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('says an older file is protected when it has an encryption stream', async () => {
    show(oleFile(['EncryptionInfo']), 'locked.xls', 'application/vnd.ms-excel');

    expect(
      await screen.findByText('This file is password-protected. Download it to open it.'),
    ).toBeTruthy();
  });
});

describe("Excel's number formats", () => {
  const grouped = (value: number, decimals = 0) =>
    new Intl.NumberFormat(undefined, {
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format(value);

  it('shows money, percentages, grouping and fixed decimals as the workbook does', () => {
    expect(formatNumber(1_250_000, '"$"#,##0')).toBe(`$${grouped(1_250_000)}`);
    expect(formatNumber(0.245, '0.0%')).toBe(`${grouped(24.5, 1)}%`);
    expect(formatNumber(0.78, '0%')).toBe('78%');
    expect(formatNumber(1234.5, '#,##0.00')).toBe(grouped(1234.5, 2));
    expect(formatNumber(-1500, '"$"#,##0_);("$"#,##0)')).toBe(`($${grouped(1500)})`);
    expect(formatNumber(-1500, '#,##0')).toBe(`-${grouped(1500)}`);
    expect(formatNumber(99.5, '[$€-407]#,##0.00')).toBe(`€${grouped(99.5, 2)}`);
    expect(formatNumber(2_500_000, '#,##0,"K"')).toBe(`${grouped(2500)}K`);
    expect(formatNumber(5, 'General')).toBeUndefined();
    expect(formatNumber(12345, '0.00E+00')).toBeUndefined();
    expect(formatCell(1_250_000, '"$"#,##0')).toEqual([`$${grouped(1_250_000)}`, 'n']);
    expect(formatCell(1_250_000)).toEqual(['1250000', 'n']);
  });

  it("reads each cell's number format from the workbook's styles", async () => {
    const files: Record<string, string> = {
      '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
      '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Revenue" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': `<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ARR</t></is></c><c r="B1" s="1"><v>1250000</v></c><c r="C1" s="2"><v>0.245</v></c><c r="D1" s="3"><v>1234.5</v></c><c r="E1"><v>42</v></c></row></sheetData></worksheet>`,
    };

    const bytes = zipSync(
      Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])),
    );

    const result = await readWorkbook(bytes.buffer, { columns: 10, rows: 10 });

    expect(result).toMatchObject({
      sheets: [
        {
          name: 'Revenue',
          rows: [
            ['ARR', `$${grouped(1_250_000)}`, `${grouped(24.5, 1)}%`, grouped(1234.5, 2), '42'],
          ],
          kinds: ['snnnn'],
        },
      ],
    });
  });
});
