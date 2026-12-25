import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { buildStandaloneHtml } from '../../../packages/plugins/plugin-slides/src/export.js';
import {
  hydrateSlideHtmlString,
  normalizeDeck,
  sanitizeSlideHtml,
} from '../../../packages/plugins/plugin-slides/src/index.js';
import { runInTime } from './runInTime.js';

function clean(inner: string): string {
  return sanitizeSlideHtml(`<section id="s1">${inner}</section>`, 's1').html;
}

function render(inner: string): HTMLElement {
  return new JSDOM(clean(inner)).window.document.body;
}

function readEmbed(inner: string): string | null | undefined {
  return render(inner).querySelector('x-embed')?.getAttribute('data-embed-srcdoc');
}

describe('sanitizeSlideHtml', () => {
  it.each([
    [
      'a slash before an SVG attribute',
      '<svg><animate/onbegin=alert(1) attributeName=x dur=1s /></svg>',
    ],
    ['an SVG attribute with no space before it', '<svg><g id="a"onload="alert(1)"></g></svg>'],
    ['a tag that never closes', '<img src=x onerror="alert(1)"'],
    ['text that spells a tag', '<p>&lt;img src=x onerror=alert(1)&gt;</p>'],
    [
      'an embed inside an attribute',
      `<p title="<x-embed style='x onmouseover=alert(1) y'>a</x-embed>">hover</p>`,
    ],
  ])('leaves no event handler behind for %s', (_name, input) => {
    for (const html of [clean(input), sanitizeSlideHtml(input).html]) {
      const handlers = Array.from(new JSDOM(html).window.document.querySelectorAll('*')).flatMap(
        (element) => element.getAttributeNames().filter((name) => name.startsWith('on')),
      );

      expect(handlers).toEqual([]);
    }
  });

  it('removes tags that could run code or change how the rest is parsed', () => {
    const body = render(
      '<style>p{}</style><svg><title><p>a</p></title><foreignObject><div>b</div></foreignObject><path d="M0 0" /></svg><template><p>c</p></template><p>Kept</p>',
    );

    expect(body.querySelector('style, title, foreignObject, template, div')).toBeNull();
    expect(body.querySelector('svg path')?.getAttribute('d')).toBe('M0 0');
    expect(body.textContent).toBe('Kept');
  });

  it.each([
    ['an HTML tag it does not know', '<video><p>A</p></video>', '<p>A</p>'],
    [
      'an SVG tag it does not know',
      '<svg><a transform="scale(2)"><path d="M0 0"></path></a></svg>',
      '<svg><g transform="scale(2)"><path d="M0 0"></path></g></svg>',
    ],
    ['attributes it does not know', '<p contenteditable="true" id="a">A</p>', '<p id="a">A</p>'],
    ['a script link', '<a href="java&#10;script:alert(1)">A</a>', '<a>A</a>'],
    ['a script image', '<img src="javascript:alert(1)" alt="A">', '<img alt="A">'],
    [
      'an SVG that loads another file',
      '<svg><use href="https://example.com/a.svg#a"></use></svg>',
      '<svg><use></use></svg>',
    ],
    [
      'an SVG attribute that loads another file',
      '<svg><path mask="url(https://example.com/a#b)" fill="url(#c)"></path></svg>',
      '<svg><path fill="url(#c)"></path></svg>',
    ],
    [
      'animations that rewrite a handler or a link',
      '<svg><set attributeName="onload" to="a"></set><set attributeName="xlink:href" to="a"></set></svg>',
      '<svg><set to="a"></set><set to="a"></set></svg>',
    ],
    [
      'an inline style that loads another file',
      '<p style="color: red; background: url(https://example.com/a)">A</p>',
      '<p style="color:red;background:none">A</p>',
    ],
    [
      'content inside a tag that draws itself',
      '<x-icon name="Star" /><p>Fast setup</p>',
      '<x-icon name="Star"></x-icon><p>Fast setup</p>',
    ],
  ])('rewrites %s', (_name, input, output) => {
    expect(clean(input)).toBe(`<section id="s1">${output}</section>`);
  });

  it('leaves out an attribute with a name HTML cannot hold', () => {
    expect(clean('<p data-a"b="1" data-c="2">A</p>')).toBe(
      '<section id="s1"><p data-c="2">A</p></section>',
    );
  });

  it('keeps attribute values exactly', () => {
    const body = render(
      '<a href="https://example.com/?a=1&amp;b=2">Link</a><p style="font-family: &quot;Space Grotesk&quot;">Text</p><svg viewBox="0 0 8 8"><linearGradient id="g"></linearGradient><use xlink:href="#g" /></svg>',
    );

    expect(body.querySelector('a')?.getAttribute('href')).toBe('https://example.com/?a=1&b=2');
    expect(body.querySelector('p')?.getAttribute('style')).toBe('font-family: "Space Grotesk"');
    expect(body.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 8 8');
    expect(body.querySelector('linearGradient')?.id).toBe('g');
    expect(body.querySelector('use')?.getAttribute('xlink:href')).toBe('#g');
  });

  it.each([
    ['tags left open', '<p>Hello'],
    ['a whole page', '<html><head><title>A</title></head><body><p>Hi</body></html>'],
    ['a comment and an aside', '<!-- a --><aside class="nav">Menu</aside>'],
    ['a blank first line', '\n\nHi'],
  ])('keeps an embed with %s apart from the slide', (_name, document) => {
    const inner = `<x-embed style="width:9px">${document}</x-embed><h2>After</h2>`;

    expect(readEmbed(inner)).toBe(document);
    expect(render(inner).querySelector('h2')?.textContent).toBe('After');
  });

  it('keeps the document of an embed that closes itself', () => {
    const inner = '<x-embed data-embed-srcdoc="&lt;b&gt;A&lt;/b&gt;" /><h2>After</h2>';

    expect(readEmbed(inner)).toBe('<b>A</b>');
    expect(render(inner).querySelector('h2')?.textContent).toBe('After');
  });

  it.each([
    '<!-- <x-embed> -->',
    '<!--><p title="<!--"></p><x-embed><div>A</x-embed>',
    '<p title="<x-embed>"></p>',
    '<style>/* <x-embed> */</style>',
    "<x-embed title=it's>A</x-embed>",
  ])('keeps what follows %s', (inner) => {
    expect(render(`${inner}<h2>it's after</h2>`).textContent).toBe("it's after");
  });

  it('gives the same slide when it cleans a clean slide', () => {
    const once = clean(
      `<x-embed style="width:300px"><!doctype html><html><head><title>W</title></head><body><p title="it's">1 &lt; 2 &amp; 3</p><script>let a = "x";</script></body></html></x-embed>
      <table><tr><td colspan="2">Cell</td></tr></table>
      <svg><defs><linearGradient id="g"><stop offset="0" /></linearGradient></defs></svg>`,
    );

    expect(sanitizeSlideHtml(once, 's1').html).toBe(once);
    expect(clean('<pre>\n\nA</pre>')).toBe('<section id="s1"><pre>\n\nA</pre></section>');
    expect(once).toContain('&lt;p title=&quot;it&#39;s&quot;&gt;1 &amp;lt; 2 &amp;amp; 3');
  });

  it.each([
    ['nested tags', '<div>'.repeat(39_000)],
    ['tags the parser repeats', `${'<b a>'.repeat(9)}<div>${'<b a><p>x'.repeat(4_000)}`],
    ['nested tags it does not know', '<video>'.repeat(4_000)],
    ['open embeds', '<x-embed '.repeat(22_000)],
    ['stray end tags', `<svg>${'<g>'.repeat(4_900)}${'</z>'.repeat(46_000)}`],
    ['line breaks between table rows', `<table>${'<br>'.repeat(49_000)}`],
    [
      'a tag with many attributes',
      `<p ${Array.from({ length: 30_000 }, (_, at) => `a${at}`).join(' ')}>`,
    ],
    ['styles with brackets left open', '<p style="((((((">a</p><p style="())(">b</p>'],
  ])('answers quickly for a slide of %s', (_name, html) => {
    expect(() => runInTime(() => sanitizeSlideHtml(html))).not.toThrow();
  });

  it.each([
    ['too many elements', '<p>a</p>'.repeat(200), '201 elements'],
    ['deep divs', '<div>'.repeat(16), '16 levels deep'],
    ['an unknown shape', '<x-shape kind="blob"></x-shape>', 'kind="blob"'],
    ['deep tags', '<span>'.repeat(101), 'levels deep'],
    ['too many tags', '<br>'.repeat(5_001), 'over 5000 tags'],
    ['too many comments', '<!-->'.repeat(5_001), 'over 5000 tags'],
    [
      'a tag with too many attributes',
      `<p ${Array.from({ length: 201 }, (_, at) => `data-a${at}`).join(' ')}>a</p>`,
      'over 200 attributes',
    ],
    ['text that grows past the size limit', '>'.repeat(60_000), 'size limit'],
  ])('holds a slide with %s', (_name, inner, reason) => {
    const slide = sanitizeSlideHtml(`<section>${inner}</section>`);

    expect(slide.held).toBe(true);
    expect(slide.holdReason).toContain(reason);
  });

  it('drops embeds and drawings past their limits', () => {
    const body = render(
      `${'<x-embed>a</x-embed>'.repeat(20)}<svg><path d="${'M0 0'.repeat(20_000)}" /></svg>`,
    );

    expect(body.querySelectorAll('x-embed').length).toBeLessThan(20);
    expect(body.querySelector('svg')).toBeNull();
    expect(readEmbed(`<x-embed>${'a'.repeat(20_000)}</x-embed>`)).toBeUndefined();
  });
});

describe('hydrateSlideHtmlString', () => {
  it.each(['<!-- for the <head> --><p>A</p>', '<html><head><title>A</title></head></html>'])(
    'puts the network policy ahead of the embed %s',
    (document) => {
      const html = hydrateSlideHtmlString(clean(`<x-embed>${document}</x-embed>`));
      const srcdoc = new JSDOM(html).window.document.querySelector('iframe')?.srcdoc ?? '';
      const [first] = new JSDOM(srcdoc).window.document.head.children;

      expect(first.getAttribute('http-equiv')).toBe('Content-Security-Policy');
      expect(srcdoc).toContain(document);
    },
  );

  it('reads a style from the style attribute only', () => {
    const html = hydrateSlideHtmlString(
      clean('<x-shape data-style="background:blue" style="background:red"></x-shape>'),
    );

    expect(html).toContain('data-style="background:blue"');
    expect(html).toContain('--shape-fill:red');
  });

  it('cleans the style it writes for a shape', () => {
    const style = '--a:";background:red";--b:"mask:url(//example.com/a)"';

    expect(clean(`<x-shape style='${style}'></x-shape>`)).toContain('example.com');
    expect(hydrateSlideHtmlString(clean(`<x-shape style='${style}'></x-shape>`))).not.toContain(
      'example.com',
    );
  });
});

describe('buildStandaloneHtml', () => {
  it('keeps deck CSS inside its style tag', () => {
    const deck = normalizeDeck({
      css: 'a{color:red} </style><img src=x onerror=alert(1)><style> b{color:blue}',
      slides: [{ id: 's1', html: '<section id="s1"><h1>Hello</h1></section>' }],
    });

    const page = new JSDOM(buildStandaloneHtml(deck).html).window.document;

    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('h1')?.textContent).toBe('Hello');
  });
});
