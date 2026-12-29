import { fireEvent, render } from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import PptxGenJS from 'pptxgenjs';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SlideCanvas } from '../../../packages/plugins/plugin-slides/src/client/SlideCanvas';
import { buildStandaloneHtml } from '../../../packages/plugins/plugin-slides/src/export';
import { exportDeckToPptx } from '../../../packages/plugins/plugin-slides/src/export-pptx';
import { addElement } from '../../../packages/plugins/plugin-slides/src/pptx-elements';
import { normalizeDeck, type SlidesDeck } from '../../../packages/plugins/plugin-slides/src/schema';

function makeDeck(inner: string, css = ''): SlidesDeck {
  return normalizeDeck({
    css,
    slides: [{ id: 's1', html: `<section id="s1">${inner}</section>` }],
  });
}

function openWebPage(deck: SlidesDeck): Document {
  return new DOMParser().parseFromString(buildStandaloneHtml(deck).html, 'text/html');
}

function findShape(root: ParentNode, kind: string): CSSStyleDeclaration {
  return root.querySelector<SVGElement>(`x-shape[kind="${kind}"] svg`)!.style;
}

describe('Drawing the shapes of a slide', () => {
  it('exports the borders and class colors the editor shows', () => {
    const page = openWebPage(
      makeDeck(
        '<x-shape kind="ellipse" style="background:#dc2626;border:4px solid rgb(0, 128, 0)"></x-shape><x-shape kind="rect" class="tile"></x-shape>',
        '.tile { background: rgb(1, 2, 3) }',
      ),
    );

    const { fill, stroke, strokeWidth } = findShape(page, 'ellipse');

    expect([fill, stroke, strokeWidth]).toEqual(['rgb(220, 38, 38)', 'rgb(0, 128, 0)', '4px']);
    expect(page.querySelector<HTMLElement>('x-shape')!.style.borderWidth).not.toBe('4px');
    expect(findShape(page, 'rect').fill).toBe('rgb(1, 2, 3)');
  });

  it.each([
    ['background:transparent;border:4px solid #dc2626', 'transparent'],
    ['background:none;border:4px solid #dc2626', 'none'],
    ['background:var(--accent)', 'var(--accent)'],
    ['', 'currentcolor'],
  ])('fills a shape styled "%s" with %s', (css, fill) => {
    const page = openWebPage(makeDeck(`<x-shape kind="rect" style="${css}"></x-shape>`));

    expect(findShape(page, 'rect').fill.toLowerCase()).toBe(fill);
  });

  it('keeps the color of a shape when React runs effects twice', () => {
    const { container } = render(
      <StrictMode>
        <SlideCanvas
          mode="thumbnail"
          slide={makeDeck('<x-shape kind="rect" style="background:#dc2626"></x-shape>').slides[0]}
        />
      </StrictMode>,
    );

    expect(findShape(container, 'rect').fill).toBe('rgb(220, 38, 38)');
  });

  it('draws shapes, icons, connectors and sandboxed embeds in the web page', () => {
    const page = openWebPage(
      makeDeck(
        `<x-shape kind="diamond" style="width:120px;height:120px"></x-shape>
        <x-icon name="Star"></x-icon>
        <x-connector x1="100" y1="100" x2="400" y2="200" route="elbow" head="end"></x-connector>
        <x-embed style="width:300px;height:200px"><p>Hello widget</p></x-embed>`,
      ),
    );

    expect(page.querySelector('x-shape polygon')).toBeTruthy();
    expect(page.querySelector('x-icon svg')).toBeTruthy();
    expect(page.querySelector('x-connector marker')).toBeTruthy();
    expect(page.querySelector('x-embed iframe')?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(document.querySelector('.slide-host')).toBeNull();
  });

  it.each(['<!-- for the <head> --><p>A</p>', '<html><head><title>A</title></head></html>'])(
    'puts the network policy ahead of the embed %s',
    (embed) => {
      const page = openWebPage(makeDeck(`<x-embed>${embed}</x-embed>`));
      const srcdoc = page.querySelector('iframe')?.srcdoc ?? '';
      const [first] = new DOMParser().parseFromString(srcdoc, 'text/html').head.children;

      expect(first.getAttribute('http-equiv')).toBe('Content-Security-Policy');
      expect(srcdoc).toContain(embed);
    },
  );
});

describe('buildStandaloneHtml', () => {
  it('leaves out skipped slides, and speaker notes unless asked for', () => {
    const deck = makeDeck('<h1>Shown</h1><aside>Internal price</aside>');

    deck.slides.push({
      id: 's2',
      html: '<section id="s2"><h1>Hidden</h1></section>',
      skipped: true,
    });

    const { html, slideCount } = buildStandaloneHtml(deck, { includeNotes: false });

    expect(slideCount).toBe(1);
    expect(html).toContain('<h1>Shown</h1>');
    expect(html).not.toContain('Hidden');
    expect(html).not.toContain('Internal price');
    expect(buildStandaloneHtml(deck).html).toContain('data-speaker-notes="Internal price"');
  });

  it('reveals fragments in their numbered order', () => {
    const page = openWebPage(
      makeDeck(
        '<p class="fragment">Last</p><p class="fragment" data-fragment-index="2">Second</p><p class="fragment" data-fragment-index="1">First</p>',
      ),
    );

    const script = document.createElement('script');

    script.textContent = page.querySelector('script')!.textContent;
    document.body.innerHTML = page.body.innerHTML;
    document.body.append(script);

    const revealed = ['First', 'Second', 'Last'].map(() => {
      fireEvent.keyDown(document, { key: 'ArrowRight' });

      return Array.from(document.querySelectorAll('.fragment.visible'), (el) => el.textContent);
    });

    expect(revealed).toEqual([['First'], ['Second', 'First'], ['Last', 'Second', 'First']]);
  });

  it('keeps deck CSS inside its style tag', () => {
    const page = openWebPage(
      makeDeck(
        '<h1>Hello</h1>',
        'a{color:red} </style><img src=x onerror=alert(1)><style> b{color:blue}',
      ),
    );

    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('h1')?.textContent).toBe('Hello');
  });
});

describe('exportDeckToPptx', () => {
  let files: Record<string, string> = {};

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 500, 120),
    );

    vi.spyOn(PptxGenJS.prototype, 'writeFile').mockImplementation(async function (this: PptxGenJS) {
      const zip = unzipSync((await this.write({ outputType: 'uint8array' })) as Uint8Array);

      files = Object.fromEntries(
        Object.entries(zip).map(([name, data]) => [name, strFromU8(data)]),
      );

      return '';
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps the color and border of a shape, and draws lines', async () => {
    await exportDeckToPptx(
      makeDeck(
        '<x-shape kind="ellipse" style="background:#dc2626;border:4px solid rgb(0, 128, 0)"></x-shape><x-shape kind="line" style="background:#16a34a"></x-shape>',
      ),
    );

    const slide = files['ppt/slides/slide1.xml'];

    expect(slide).toContain('DC2626');
    expect(slide).toMatch(/<a:ln[^>]*><a:solidFill><a:srgbClr val="008000"/);
    expect(slide).toMatch(/<a:ln[^>]*><a:solidFill><a:srgbClr val="16A34A"/);
    expect(slide).not.toContain('2563EB');
  });

  it('leaves an outlined shape empty, and an invisible divider out', async () => {
    await exportDeckToPptx(
      makeDeck(
        '<x-shape kind="rect" style="background:transparent;border:4px solid #dc2626"></x-shape><hr style="border:none;background:transparent">',
      ),
    );

    const slide = files['ppt/slides/slide1.xml'];

    expect(slide).toMatch(/<a:noFill\/><a:ln[^>]*><a:solidFill><a:srgbClr val="DC2626"/);
    expect(slide.match(/<p:sp>/g)).toHaveLength(1);
  });

  it('keeps the color of an icon', () => {
    const slide = new PptxGenJS().addSlide();
    const addImage = vi.spyOn(slide, 'addImage');
    const { container } = render(<svg stroke="currentColor" style={{ color: '#dc2626' }} />);

    addElement(container, {
      slide,
      origin: new DOMRect(),
      pxPerInch: 192,
      slideWidth: 10,
      fontMode: 'current',
      warnings: new Set(),
    });

    const svg = atob(addImage.mock.calls[0][0].data!.split(',')[1]);

    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('stroke="rgb(220, 38, 38)"');
  });
});
