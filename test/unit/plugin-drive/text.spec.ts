import { readFile } from 'node:fs/promises';

import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { extractText } from '../../../packages/plugins/plugin-drive/src/text.js';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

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
