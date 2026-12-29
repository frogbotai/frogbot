import { readFile } from 'node:fs/promises';

import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { extractText } from '../../../packages/plugins/plugin-drive/src/text.js';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

function pdf(pages: string[]): Uint8Array {
  const kids = pages.map((_, index) => `${index * 2 + 4} 0 R`).join(' ');
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ...pages.flatMap((text, index) => {
      const content = `BT /F1 12 Tf 20 700 Td (${text}) Tj ET`;

      return [
        `<</Type/Page/Parent 2 0 R/MediaBox[0 0 60000 800]/Resources<</Font<</F1 3 0 R>>>>/Contents ${index * 2 + 5} 0 R>>`,
        `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
      ];
    }),
  ];

  const offsets: string[] = [];
  let file = '%PDF-1.4\n';

  for (const object of objects) {
    offsets.push(`${String(file.length).padStart(10, '0')} 00000 n \n`);
    file += `${offsets.length} 0 obj\n${object}\nendobj\n`;
  }

  const size = objects.length + 1;
  const xref = `xref\n0 ${size}\n0000000000 65535 f \n${offsets.join('')}`;

  return strToU8(
    `${file}${xref}trailer\n<</Root 1 0 R/Size ${size}>>\nstartxref\n${file.length}\n%%EOF`,
  );
}

function slide(...runs: string[]): Uint8Array {
  return strToU8(
    `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p>${runs.map((run) => `<a:r><a:t>${run}</a:t></a:r>`).join('')}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  );
}

describe('Drive text extraction', () => {
  it('reads a PDF from the Buffer file storage returns, and leaves the Buffer as it was', async () => {
    const bytes = await readFile(new URL('../../live/fixtures/agreement.pdf', import.meta.url));
    const before = Buffer.from(bytes);

    const text = await extractText({
      bytes,
      filename: 'agreement.pdf',
      mimeType: 'application/pdf',
    });

    expect(text).toContain('Lily Pad Hosting Agreement');
    expect(bytes.equals(before)).toBe(true);
  });

  it('reads a PDF page by page, lets other work run between pages, and stops at the limit', async () => {
    const pages = Array.from(
      { length: 60 },
      (_, index) => `Page${index + 1} ${'word '.repeat(1000)}`,
    );

    let turns = 0;
    let reading = true;

    const count = () => {
      turns += 1;
      if (reading) setImmediate(count);
    };

    setImmediate(count);

    const text = await extractText({
      bytes: pdf(pages),
      filename: 'long.pdf',
      limit: 200_000,
      mimeType: 'application/pdf',
    });

    reading = false;

    expect(text).toMatch(/^Page1 word .*word Page2 word/);
    expect(text).toContain('Page40 ');
    expect(text).not.toContain('Page41 ');
    expect(turns).toBeGreaterThan(30);
  });

  it('reads every page of a PDF without a limit', async () => {
    const pages = Array.from(
      { length: 60 },
      (_, index) => `Page${index + 1} ${'word '.repeat(1000)}`,
    );

    const text = await extractText({
      bytes: pdf(pages),
      filename: 'long.pdf',
      mimeType: 'application/pdf',
    });

    expect(text).toContain('Page60 ');
  });

  it("reads a PowerPoint deck through core's reader, in slide order, with entities decoded", async () => {
    const deck = zipSync({
      'ppt/slides/slide10.xml': slide('Ten'),
      'ppt/slides/slide2.xml': slide('Mango ', 'roadmap &amp; plan'),
    });

    const text = await extractText({ bytes: deck, filename: 'review.pptx', mimeType: PPTX });

    expect(text).toContain('Mango roadmap & plan');
    expect(text?.indexOf('Mango')).toBeLessThan(text?.indexOf('Ten') ?? -1);
  });

  it('reads a deck sent with a generic type by its .pptx name, and leaves unknown bytes without text', async () => {
    const deck = zipSync({ 'ppt/slides/slide1.xml': slide('Quarterly kiwi review') });

    await expect(
      extractText({ bytes: deck, filename: 'review.pptx', mimeType: 'application/octet-stream' }),
    ).resolves.toContain('Quarterly kiwi review');
    await expect(
      extractText({
        bytes: new Uint8Array([0, 1, 2]),
        filename: 'dot.bin',
        mimeType: 'application/octet-stream',
      }),
    ).resolves.toBeUndefined();
  });

  it("refuses a deck whose slides inflate past core's Office zip guard instead of reading them", async () => {
    const big = new Uint8Array(4_500_000).fill(97);
    const entries: Record<string, Uint8Array> = {};

    for (let index = 1; index <= 13; index += 1) entries[`ppt/slides/slide${index}.xml`] = big;

    await expect(
      extractText({ bytes: zipSync(entries, { level: 1 }), filename: 'big.pptx', mimeType: PPTX }),
    ).rejects.toThrow();
  });
});
