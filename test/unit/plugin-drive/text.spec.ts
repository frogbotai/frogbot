import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { extractText, pptxText } from '../../../packages/plugins/plugin-drive/src/text.js';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

function slide(...runs: string[]): Uint8Array {
  return strToU8(
    `<p:sld><p:cSld><p:spTree>${runs.map((run) => `<a:r><a:t>${run}</a:t></a:r>`).join('')}</p:spTree></p:cSld></p:sld>`,
  );
}

describe('Drive text extraction', () => {
  it('reads a PowerPoint deck slide by slide, in slide order, with entities decoded', async () => {
    const deck = zipSync({
      'ppt/slides/slide10.xml': slide('Ten'),
      'ppt/slides/slide2.xml': slide('Mango', 'roadmap &amp; plan'),
      'ppt/notesSlides/notesSlide1.xml': slide('speaker notes'),
      'ppt/slides/_rels/slide2.xml.rels': strToU8('<Relationships/>'),
    });

    await expect(pptxText(deck)).resolves.toBe('Mango roadmap & plan\n\nTen');
  });

  it('routes a .pptx to the deck reader and leaves unknown bytes without text', async () => {
    const deck = zipSync({ 'ppt/slides/slide1.xml': slide('Quarterly kiwi review') });

    await expect(
      extractText({ bytes: deck, filename: 'review.pptx', mimeType: PPTX }),
    ).resolves.toBe('Quarterly kiwi review');
    await expect(
      extractText({
        bytes: new Uint8Array([0, 1, 2]),
        filename: 'dot.bin',
        mimeType: 'application/octet-stream',
      }),
    ).resolves.toBeUndefined();
  });

  it('refuses a deck whose slides inflate past the Office zip budget instead of reading them', async () => {
    const big = new Uint8Array(4_500_000).fill(97);
    const entries: Record<string, Uint8Array> = {};

    for (let index = 1; index <= 13; index += 1) entries[`ppt/slides/slide${index}.xml`] = big;

    await expect(pptxText(zipSync(entries, { level: 1 }))).rejects.toThrow();
  });
});
