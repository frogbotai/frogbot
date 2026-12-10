import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { coreFileViewers } from '../../../../packages/ui/src/chat/panel/core-viewers';
import { FileView } from '../../../../packages/ui/src/chat/panel/file-view';
import {
  fileMediaType,
  type FileViewer,
} from '../../../../packages/ui/src/chat/panel/file-viewers';
import { sanitizeOfficeHtml } from '../../../../packages/ui/src/chat/panel/viewers/office-html';
import {
  readOffice,
  transferables,
} from '../../../../packages/ui/src/chat/panel/viewers/office-read';
import { readZip } from '../../../../packages/ui/src/chat/panel/viewers/office-zip';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78,
  0x9c, 0x63, 0, 1, 0, 0, 5, 0, 1, 0x0d, 0x0a, 0x2d, 0xb4, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function zip(files: Record<string, string | Uint8Array>): Uint8Array<ArrayBuffer> {
  const zipped = zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, data]) => [
        name,
        typeof data === 'string' ? strToU8(data) : data,
      ]),
    ),
  );

  return new Uint8Array(zipped);
}

function docx(body: string) {
  return zip({
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  });
}

function cell(ref: string, value: string | number) {
  return typeof value === 'number'
    ? `<c r="${ref}"><v>${value}</v></c>`
    : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
}

function sheetXml(rows: (string | number)[][]) {
  const body = rows
    .map(
      (row, index) =>
        `<row r="${index + 1}">${row
          .map((value, column) => cell(`${String.fromCharCode(65 + column)}${index + 1}`, value))
          .join('')}</row>`,
    )
    .join('');

  return `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

function xlsx(sheets: Record<string, (string | number)[][]>) {
  const names = Object.keys(sheets);

  return zip({
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names
      .map(
        (_, index) =>
          `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('')}</Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
      .map((name, index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
      .join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names
      .map(
        (_, index) =>
          `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
      )
      .join('')}</Relationships>`,
    ...Object.fromEntries(
      Object.values(sheets).map((rows, index) => [
        `xl/worksheets/sheet${index + 1}.xml`,
        sheetXml(rows),
      ]),
    ),
  });
}

const P_NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function slideXml(paragraphs: string[], image = false) {
  const text = paragraphs.map((value) => `<a:p><a:r><a:t>${value}</a:t></a:r></a:p>`).join('');
  const picture = image ? '<p:pic><p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>' : '';

  return `<?xml version="1.0"?><p:sld ${P_NS}><p:cSld><p:spTree><p:sp><p:txBody>${text}</p:txBody></p:sp>${picture}</p:spTree></p:cSld></p:sld>`;
}

function pptx(slides: string[][], { image = false } = {}) {
  const order = slides.map((_, index) => index + 1).reverse();

  return zip({
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${P_NS}><p:sldIdLst>${order
      .map((number) => `<p:sldId id="${255 + number}" r:id="rId${number}"/>`)
      .join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slides
      .map(
        (_, index) =>
          `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${index + 1}.xml"/>`,
      )
      .join('')}</Relationships>`,
    ...Object.fromEntries(
      slides.map((paragraphs, index) => [
        `ppt/slides/slide${index + 1}.xml`,
        slideXml(paragraphs, image && index === 0),
      ]),
    ),
    ...(image
      ? {
          'ppt/slides/_rels/slide1.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`,
          'ppt/media/image1.png': PNG,
        }
      : {}),
  });
}

function show(
  bytes: Uint8Array<ArrayBuffer>,
  name: string,
  mediaType: string,
  viewers?: FileViewer[],
) {
  const blob = new Blob([bytes], { type: mediaType });
  const file = { blob, mediaType: fileMediaType({ mediaType, name }), name, url: `blob:${name}` };

  return render(<FileView file={file} viewers={viewers ?? coreFileViewers} />);
}

function withCaps(type: string, caps: FileViewer['caps']): FileViewer[] {
  return coreFileViewers.map((viewer) => (viewer.mime === type ? { ...viewer, caps } : viewer));
}

describe('Office file viewers', () => {
  it('shows a Word document as safe HTML', async () => {
    show(
      docx(
        '<w:p><w:r><w:t>Quarterly plan</w:t></w:r></w:p><w:p><w:r><w:t>Ship the panel.</w:t></w:r></w:p>',
      ),
      'plan.docx',
      DOCX,
    );

    expect(await screen.findByText('Quarterly plan')).toBeTruthy();
    expect(screen.getByText('Ship the panel.')).toBeTruthy();
  });

  it('strips scripts, handlers and unsafe links from converted HTML', () => {
    const html = sanitizeOfficeHtml(
      '<p onclick="x()">Hi <a href="javascript:alert(1)">bad</a> <a href="https://frogbot.ai">ok</a></p><script>alert(1)</script><img src="https://evil.test/x.png"><img src="data:image/png;base64,AAAA" alt="pic"><iframe src="https://x"></iframe><div><b>kept</b></div>',
    );

    expect(html).not.toMatch(/script|onclick|javascript|iframe|evil|<div/);
    expect(html).toContain('<b>kept</b>');
    expect(html).toContain('href="https://frogbot.ai"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
  });

  it('shows each Excel sheet as a grid with A, B, C headers and row numbers, and caps the rows', async () => {
    const rows = [
      ['Name', 'Score'],
      ...Array.from({ length: 30 }, (_, index) => [`p${index}`, index]),
    ];

    show(
      xlsx({ People: rows, Totals: [['Sum'], [435]] }),
      'scores.xlsx',
      XLSX,
      withCaps(XLSX, { rows: 10, columns: 200 }),
    );

    const table = await screen.findByRole('table');
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);

    expect(headers).toEqual(['A', 'B']);
    expect(within(table).getByText('Name')).toBeTruthy();
    expect(within(table).getByRole('rowheader', { name: '10' })).toBeTruthy();
    expect(within(table).getByText('p8')).toBeTruthy();
    expect(within(table).queryByText('p9')).toBeNull();
    expect(within(table).getByRole('cell', { name: '7' }).getAttribute('data-kind')).toBe('n');
    expect(within(table).getByRole('cell', { name: 'Name' }).getAttribute('data-kind')).toBeNull();
    expect(screen.getByRole('note').textContent).toContain('10 of 31 rows · 2 columns');

    await userEvent.click(screen.getByRole('tab', { name: 'Totals' }));

    expect(await screen.findByText('435')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Totals' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('note').textContent).toBe('2 rows · 1 column');
  });

  it('caps an Excel sheet at its columns and says how many it left out', async () => {
    const wide = [Array.from({ length: 8 }, (_, index) => `c${index + 1}`)];

    show(xlsx({ Wide: wide }), 'wide.xlsx', XLSX, withCaps(XLSX, { rows: 10, columns: 5 }));

    const table = await screen.findByRole('table');

    expect(within(table).getAllByRole('columnheader')).toHaveLength(5);
    expect(within(table).getByText('c5')).toBeTruthy();
    expect(within(table).queryByText('c6')).toBeNull();
    expect(screen.getByRole('note').textContent).toContain('1 row · 5 of 8 columns');
  });

  it('draws only the rows in view of a 10,000-row sheet', async () => {
    const rows = Array.from({ length: 12_000 }, (_, index) => [`r${index + 1}`, index]);

    show(xlsx({ Big: rows }), 'big.xlsx', XLSX);

    const table = await screen.findByRole('table', undefined, { timeout: 10_000 });

    expect(screen.getByRole('note').textContent).toContain('10,000 of 12,000 rows · 2 columns');
    expect(table.getAttribute('aria-rowcount')).toBe('10001');
    expect(within(table).getAllByRole('row').length).toBeLessThan(80);
    expect(within(table).getByText('r1')).toBeTruthy();
    expect(within(table).queryByText('r9000')).toBeNull();
  }, 20_000);

  it('reads a sheet whose only cell is past the caps without parsing a million rows', async () => {
    show(hugeSheet(), 'huge.xlsx', XLSX);

    expect(
      await screen.findByText(
        'Nothing in the first 10,000 rows and 200 columns of 1,048,576 rows.',
      ),
    ).toBeTruthy();
  });

  it('shows PowerPoint slides in presentation order on a stage, and caps the slides', async () => {
    show(
      pptx([['First title', 'First body'], ['Second title'], ['Third title']], { image: true }),
      'deck.pptx',
      PPTX,
      withCaps(PPTX, { pages: 2 }),
    );

    const stage = await screen.findByRole('region', { name: 'Slide 1 of 2' });

    expect(within(stage).getByText('Third title')).toBeTruthy();
    expect(screen.getByText('Slide 1 / 2')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Next slide' }));

    expect(
      within(screen.getByRole('region', { name: 'Slide 2 of 2' })).getByText('Second title'),
    ).toBeTruthy();
    expect(screen.getByText('Showing the first 2 of 3 slides.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Slide \d$/ })).toHaveLength(2);
  });

  it('shows a slide image as an object URL', async () => {
    show(pptx([['Only title', 'Body line']], { image: true }), 'one.pptx', PPTX);

    const slide = await screen.findByRole('region', { name: 'Slide 1 of 1' });

    expect(within(slide).getByText('Body line')).toBeTruthy();
    expect(
      (await within(slide).findByRole('img', { name: 'Picture' })).getAttribute('src'),
    ).toMatch(/^blob:/);
  });

  it.each([
    ['fake.docx', DOCX, 'Word'],
    ['fake.xlsx', XLSX, 'Excel'],
    ['fake.pptx', PPTX, 'PowerPoint'],
  ])('refuses %s when it is not a zip', async (name, type, label) => {
    show(new Uint8Array(strToU8('not a zip at all')), name, type);

    expect(await screen.findByText(`This file isn't a readable ${label} file.`)).toBeTruthy();
  });

  it('says a file over the byte cap is too large', async () => {
    show(
      docx('<w:p><w:r><w:t>x</w:t></w:r></w:p>'),
      'big.docx',
      DOCX,
      withCaps(DOCX, { bytes: 10 }),
    );

    expect(await screen.findByText(/which is too large to preview here/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('refuses a zip that expands past 100 MB even when it declares small sizes', () => {
    const bomb = zip({ 'word/document.xml': new Uint8Array(110 * 1024 * 1024) });
    const view = new DataView(bomb.buffer);

    for (let offset = 0; offset < bomb.length - 4; offset += 1) {
      const signature = view.getUint32(offset, true);

      if (signature === 0x04034b50) view.setUint32(offset + 22, 1000, true);
      if (signature === 0x02014b50) view.setUint32(offset + 24, 1000, true);
    }

    expect(bomb.length).toBeLessThan(1_000_000);
    expect(() => readZip(bomb, () => false)).toThrow('too-large');
  }, 30_000);

  it('prefixes ids from the document, so bookmark names never become bare ids in the page', async () => {
    show(
      docx(
        '<w:p><w:bookmarkStart w:id="0" w:name="opener"/><w:r><w:t>Marked</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>',
      ),
      'marked.docx',
      DOCX,
    );

    expect(await screen.findByText('Marked')).toBeTruthy();
    expect(document.getElementById('opener')).toBeNull();
    expect(document.getElementById('docx-opener')).toBeTruthy();
  });

  it('picks the Office viewers by extension when the stored type is generic', () => {
    expect(fileMediaType({ mediaType: 'application/octet-stream', name: 'a.docx' })).toBe(DOCX);
    expect(fileMediaType({ mediaType: '', name: 'b.XLSX' })).toBe(XLSX);
    expect(fileMediaType({ mediaType: 'application/octet-stream', name: 'c.pptx' })).toBe(PPTX);
    expect(fileMediaType({ mediaType: 'text/plain', name: 'extracted.docx' })).toBe('text/plain');
  });
});

class SilentWorker {
  static urls: string[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;

  constructor(url: URL) {
    SilentWorker.urls.push(String(url));
  }

  postMessage() {}

  terminate() {
    this.terminated = true;
  }
}

describe('Office viewers off the main thread', () => {
  it('posts a PowerPoint with several stored entries back from the worker', async () => {
    const bytes = zipSync({
      'ppt/presentation.xml': [strToU8('<p/>'), { level: 6 }],
      'ppt/media/image1.png': [new Uint8Array(100).fill(1), { level: 0 }],
      'ppt/media/image2.png': [new Uint8Array(100).fill(2), { level: 0 }],
    });

    const result = await readOffice({ kind: 'powerpoint', buffer: bytes.buffer.slice(0) });

    expect(() => structuredClone(result, { transfer: transferables(result) })).not.toThrow();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    SilentWorker.urls = [];
  });

  it.each([
    ['plan.docx', DOCX, () => docx('<w:p><w:r><w:t>x</w:t></w:r></w:p>')],
    ['deck.pptx', PPTX, () => pptx([['Only title']])],
    ['scores.xlsx', XLSX, () => xlsx({ Sheet: [['a']] })],
  ])(
    'reads %s in a worker, and says it is too large when the worker takes over 20 seconds',
    async (name, type, bytes) => {
      vi.stubGlobal('Worker', SilentWorker);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      show(bytes(), name, type);

      await vi.waitFor(() => expect(SilentWorker.urls).toHaveLength(1));
      await vi.advanceTimersByTimeAsync(20_000);

      expect(await screen.findByText(/too large to preview/)).toBeTruthy();
    },
  );
});

function hugeSheet() {
  return zip({
    ...unzipSync(xlsx({ Huge: [['a']] })),
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1048576"><c r="XFD1048576" t="inlineStr"><is><t>far</t></is></c></row></sheetData></worksheet>`,
  });
}
