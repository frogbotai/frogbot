import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { officeText } from '../../../../../packages/frogbot/src/uploads/office/officeText.js';
import { pptxText } from '../../../../../packages/frogbot/src/uploads/office/pptxText.js';
import { OfficeFileError } from '../../../../../packages/frogbot/src/uploads/office/zipGuard.js';

const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const NOTES_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide';

function shape(paragraphs: string[], placeholder = '') {
  const body = paragraphs.map((text) => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`).join('');

  return `<p:sp><p:nvSpPr><p:nvPr>${placeholder}</p:nvPr></p:nvSpPr><p:txBody>${body}</p:txBody></p:sp>`;
}

function slide(...shapes: string[]) {
  return strToU8(
    `<p:sld ${P} ${A}><p:cSld><p:spTree>${shapes.join('')}</p:spTree></p:cSld></p:sld>`,
  );
}

function deck(order: number[], extra: Record<string, Uint8Array> = {}) {
  const ids = order.map((n) => `<p:sldId id="${255 + n}" r:id="rId${n}"/>`).join('');
  const rels = order
    .map((n) => `<Relationship Id="rId${n}" Target="slides/slide${n}.xml" Type="slide"/>`)
    .join('');

  return zipSync({
    'ppt/presentation.xml': strToU8(
      `<p:presentation ${P} ${R}><p:sldIdLst>${ids}</p:sldIdLst></p:presentation>`,
    ),
    'ppt/_rels/presentation.xml.rels': strToU8(`<Relationships>${rels}</Relationships>`),
    ...extra,
  });
}

const NOTES_RELATIONSHIP = `<Relationship Id="rId9" Type="${NOTES_TYPE}" Target="../notesSlides/notesSlide1.xml"/>`;

function readingTime(archive: Uint8Array) {
  const times = Array.from({ length: 3 }, () => {
    const start = performance.now();

    pptxText(archive);

    return performance.now() - start;
  });

  return Math.min(...times);
}

describe('pptxText', () => {
  it('reads each slide in presentation order, a paragraph per line', () => {
    const archive = deck([2, 1], {
      'ppt/slides/slide1.xml': slide(shape(['Second', 'B &amp; C'])),
      'ppt/slides/slide2.xml': slide(shape(['First title']), shape(['Point one', 'Point two'])),
    });

    expect(pptxText(archive)).toBe(
      '## Slide 1\nFirst title\nPoint one\nPoint two\n\n## Slide 2\nSecond\nB & C',
    );
  });

  it("adds the speaker notes' body text, not the slide image or number", () => {
    const archive = deck([1], {
      'ppt/slides/slide1.xml': slide(shape(['Roadmap'])),
      'ppt/slides/_rels/slide1.xml.rels': strToU8(
        `<Relationships><Relationship Id="rId9" Type="${NOTES_TYPE}" Target="../notesSlides/notesSlide1.xml"/></Relationships>`,
      ),
      'ppt/notesSlides/notesSlide1.xml': strToU8(
        `<p:notes ${P} ${A}><p:cSld><p:spTree>${shape(['Slide image'], '<p:ph type="sldImg"/>')}${shape(['Say hello', 'Then demo'], '<p:ph type="body" idx="1"/>')}${shape(['1'], '<p:ph type="sldNum"/>')}</p:spTree></p:cSld></p:notes>`,
      ),
    });

    expect(pptxText(archive)).toBe('## Slide 1\nRoadmap\n\nNotes:\nSay hello\nThen demo');
  });

  it('reads a slide listed twice, and notes shared by two slides, once', () => {
    const relationships = strToU8(`<Relationships>${NOTES_RELATIONSHIP}</Relationships>`);

    const archive = deck([1, 2, 1], {
      'ppt/slides/slide1.xml': slide(shape(['One'])),
      'ppt/slides/slide2.xml': slide(shape(['Two'])),
      'ppt/slides/_rels/slide1.xml.rels': relationships,
      'ppt/slides/_rels/slide2.xml.rels': relationships,
      'ppt/notesSlides/notesSlide1.xml': slide(shape(['Say hello'], '<p:ph type="body"/>')),
    });

    expect(pptxText(archive)).toBe('## Slide 1\nOne\n\nNotes:\nSay hello\n\n## Slide 2\nTwo');
  });

  it.each([
    ['paragraphs', (count: number) => ({ slide: '<a:p>'.repeat(count) })],
    ['paragraph tags', (count: number) => ({ slide: '<a:p '.repeat(count) })],
    ['shapes', (count: number) => ({ notes: '<p:sp>'.repeat(count) })],
    ['placeholders', (count: number) => ({ notes: `<p:sp>${'<p:ph '.repeat(count)}</p:sp>` })],
    ['relationships', (count: number) => ({ rels: '<Relationship '.repeat(count) })],
  ])('reads unfinished %s in time that grows with their number', (_, parts) => {
    const archive = (count: number) => {
      const { slide = '', notes = '', rels = '' } = parts(count) as Record<string, string>;

      return deck([1], {
        'ppt/slides/slide1.xml': strToU8(slide),
        'ppt/slides/_rels/slide1.xml.rels': strToU8(NOTES_RELATIONSHIP + rels),
        'ppt/notesSlides/notesSlide1.xml': strToU8(notes),
      });
    };

    expect(readingTime(archive(80_000))).toBeLessThan(readingTime(archive(20_000)) * 8 + 50);
  });

  it('refuses a file with no slides', () => {
    expect(() => pptxText(deck([]))).toThrow(OfficeFileError);
  });

  it('is what officeText returns for a .pptx upload', async () => {
    const archive = deck([1], { 'ppt/slides/slide1.xml': slide(shape(['Hello'])) });

    await expect(officeText({ bytes: archive, filename: 'deck.pptx', kind: 'pptx' })).resolves.toBe(
      '## Slide 1\nHello',
    );
  });
});
