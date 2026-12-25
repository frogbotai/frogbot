import { type DefaultTreeAdapterTypes, html as parse5Html } from 'parse5';

import { loadsFile, sanitizeInlineStyle } from './css-scope.js';
import { escapeAttr, escapeText } from './html-entities.js';
import { resolveSlideIconName } from './icons.js';
import { PARSE_LIMIT_REASON, parseSlide, readText } from './parse-slide.js';
import { SLIDE_LIMITS } from './schema.js';

export const ALLOWED_SHAPE_KINDS = [
  'rect',
  'rounded',
  'ellipse',
  'diamond',
  'arrow-right',
  'arrow-left',
  'arrow-up',
  'arrow-down',
  'line',
] as const;

export type SlideShapeKind = (typeof ALLOWED_SHAPE_KINDS)[number];

const ALLOWED_SHAPE_SET = new Set<string>(ALLOWED_SHAPE_KINDS);

export const ALLOWED_HTML_TAGS = new Set([
  'section',
  'h1',
  'h2',
  'h3',
  'h4',
  'p',
  'ul',
  'ol',
  'li',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'a',
  'span',
  'div',
  'header',
  'footer',
  'figure',
  'figcaption',
  'blockquote',
  'pre',
  'code',
  'dl',
  'dt',
  'dd',
  'img',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'hr',
  'x-shape',
  'x-icon',
  'x-connector',
  'x-embed',
]);

const TOO_BIG_REASON = `Slide exceeds the ${Math.round(SLIDE_LIMITS.maxSlideHtmlLength / 1000)} KB size limit.`;

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const DROPPED_TAGS = new Set([
  'applet',
  'aside',
  'base',
  'button',
  'canvas',
  'desc',
  'embed',
  'foreignobject',
  'form',
  'iframe',
  'input',
  'link',
  'meta',
  'noscript',
  'object',
  'script',
  'select',
  'style',
  'template',
  'textarea',
  'title',
]);

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'mask',
  'pattern',
  'filter',
  'fegaussianblur',
  'feoffset',
  'feblend',
  'fecolormatrix',
  'femerge',
  'femergenode',
  'fedropshadow',
  'marker',
  'symbol',
  'use',
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
  'mpath',
]);

const ALLOWED_ATTRIBUTES = new Set([
  'alt',
  'class',
  'colspan',
  'dir',
  'height',
  'hidden',
  'id',
  'lang',
  'role',
  'rowspan',
  'title',
  'width',
]);

const TAG_ATTRIBUTES: Record<string, Set<string>> = {
  'x-shape': new Set(['kind']),
  'x-icon': new Set(['name']),
  'x-connector': new Set([
    'x1',
    'y1',
    'x2',
    'y2',
    'head',
    'head-start',
    'head-end',
    'route',
    'bend',
    'from',
  ]),
};

const ATTRIBUTE_NAME = /^[a-z_][\w:.-]*$/i;

export type SlideDiagnostic = {
  level: 'warning' | 'error';
  message: string;
};

export type SanitizedSlideResult = {
  html: string;
  held: boolean;
  holdReason?: string;
  diagnostics: SlideDiagnostic[];
};

export function isSafeHref(url: string): boolean {
  const trimmed = url.trim();

  if (trimmed.startsWith('#slide-')) return true;

  try {
    const parsed = new URL(trimmed);

    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();

  if (!trimmed) return false;

  if (
    trimmed.startsWith('/_blob/') ||
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('project/ds/') ||
    trimmed.startsWith('blob:')
  ) {
    return true;
  }

  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return trimmed.length <= 2_500_000;
  }

  try {
    const parsed = new URL(trimmed);

    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

type Element = DefaultTreeAdapterTypes.Element;

type Walk = {
  diagnostics: SlideDiagnostic[];
  elements: number;
  embeds: number;
  deepestDiv: number;
  holdReason?: string;
};

function warn(walk: Walk, message: string): void {
  walk.diagnostics.push({ level: 'warning', message });
}

function isSvg(element: Element): boolean {
  return element.namespaceURI === parse5Html.NS.SVG;
}

function getAttribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function isAllowedAttribute(element: Element, name: string): boolean {
  return (
    isSvg(element) ||
    ALLOWED_ATTRIBUTES.has(name) ||
    name.startsWith('aria-') ||
    name.startsWith('data-') ||
    Boolean(TAG_ATTRIBUTES[element.tagName]?.has(name))
  );
}

function cleanLink(element: Element, name: string, href: string, walk: Walk): string {
  if (isSvg(element)) return href.startsWith('#') ? ` ${name}="${escapeAttr(href)}"` : '';
  if (element.tagName !== 'a') return '';

  if (!isSafeHref(href)) {
    warn(walk, `Dropped unsafe link href "${href.slice(0, 40)}".`);

    return '';
  }

  return ` href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer"`;
}

function cleanImageSource(element: Element, src: string, walk: Walk): string {
  if (element.tagName !== 'img') return '';

  if (!isSafeImageSrc(src)) {
    warn(walk, `Dropped unsafe image src "${src.slice(0, 40)}".`);

    return '';
  }

  return ` src="${escapeAttr(src)}"`;
}

function cleanAttribute(
  element: Element,
  { name: localName, prefix, value }: Element['attrs'][number],
  walk: Walk,
): string {
  const name = prefix ? `${prefix}:${localName}` : localName;

  if (/^on/i.test(localName)) {
    walk.diagnostics.push({ level: 'error', message: `Stripped event handler "${name}".` });

    return '';
  }

  if (!ATTRIBUTE_NAME.test(name)) return '';
  if (localName === 'href') return cleanLink(element, name, value, walk);
  if (localName === 'src') return cleanImageSource(element, value, walk);

  if (localName === 'style') {
    const style = sanitizeInlineStyle(value);

    return style ? ` style="${escapeAttr(style)}"` : '';
  }

  if (isSvg(element) && loadsFile(value)) return '';
  if (localName === 'attributeName' && /^\s*(?:on|(?:xlink:)?href)/i.test(value)) return '';

  return isAllowedAttribute(element, name) ? ` ${name}="${escapeAttr(value)}"` : '';
}

function cleanAttributes(element: Element, walk: Walk): string {
  return element.attrs.map((attribute) => cleanAttribute(element, attribute, walk)).join('');
}

function cleanChildren(
  parent: DefaultTreeAdapterTypes.ParentNode,
  walk: Walk,
  divs: number,
): string {
  return parent.childNodes.map((node) => cleanNode(node, walk, divs)).join('');
}

function cleanEmbed(element: Element, walk: Walk): string {
  const inner = readText(element);
  const document = inner.trim() ? inner : (getAttribute(element, 'data-embed-srcdoc') ?? '');

  if (walk.embeds >= SLIDE_LIMITS.maxEmbedsPerSlide) {
    warn(walk, `Dropped <x-embed> past the ${SLIDE_LIMITS.maxEmbedsPerSlide}-per-slide limit.`);

    return '';
  }

  if (document.length > SLIDE_LIMITS.maxEmbedBytes) {
    warn(walk, `Dropped <x-embed> over ${SLIDE_LIMITS.maxEmbedBytes} bytes.`);

    return '';
  }

  walk.embeds += 1;

  const attributes = cleanAttributes(
    { ...element, attrs: element.attrs.filter(({ name }) => name !== 'data-embed-srcdoc') },
    walk,
  );

  return `<x-embed${attributes} data-embed-srcdoc="${escapeAttr(document)}"></x-embed>`;
}

function checkCustomElement(element: Element, walk: Walk): void {
  if (element.tagName === 'x-shape') {
    const kind = (getAttribute(element, 'kind') ?? 'rect').toLowerCase();

    if (!ALLOWED_SHAPE_SET.has(kind)) walk.holdReason = `Unknown <x-shape kind="${kind}">.`;
  }

  if (element.tagName === 'x-icon') {
    const name = getAttribute(element, 'name');

    if (name && !resolveSlideIconName(name)) {
      warn(walk, `Unknown <x-icon name="${name}">; fell back to Star.`);
    }
  }
}

function cleanElement(element: Element, walk: Walk, outerDivs: number): string {
  const tag = element.tagName.toLowerCase();
  const svg = isSvg(element);

  if (tag === 'aside') return '';

  if (DROPPED_TAGS.has(tag)) {
    if (tag === 'script' || tag === 'iframe' || tag === 'object') {
      walk.diagnostics.push({
        level: 'error',
        message: `Disallowed <${tag}> tag removed outside <x-embed>.`,
      });
    } else {
      warn(walk, `Removed unsupported <${tag}> tag.`);
    }

    return '';
  }

  const allowed = (svg ? ALLOWED_SVG_TAGS : ALLOWED_HTML_TAGS).has(tag);

  if (!allowed) {
    warn(walk, `Unsupported tag <${tag}> stripped.`);

    if (!svg) return cleanChildren(element, walk, outerDivs);
  }

  if (tag === 'x-embed') return cleanEmbed(element, walk);

  if (tag === 'svg') {
    const { startOffset, endOffset } = element.sourceCodeLocation!;

    if (endOffset - startOffset > SLIDE_LIMITS.maxSvgBytes) {
      warn(walk, `Inline <svg> exceeded ${SLIDE_LIMITS.maxSvgBytes} bytes and was omitted.`);

      return '';
    }
  }

  const divs = outerDivs + (tag === 'div' ? 1 : 0);

  if (!svg || tag === 'svg') walk.elements += 1;

  walk.deepestDiv = Math.max(walk.deepestDiv, divs);
  checkCustomElement(element, walk);

  const name = allowed ? element.tagName : 'g';
  const open = `<${name}${cleanAttributes(element, walk)}>`;

  if (VOID_TAGS.has(tag)) return open;

  const children = cleanChildren(element, walk, divs);

  if (tag === 'pre' && children.startsWith('\n')) return `${open}\n${children}</${name}>`;

  return Object.hasOwn(TAG_ATTRIBUTES, tag)
    ? `${open}</${name}>${children}`
    : `${open}${children}</${name}>`;
}

function cleanNode(node: DefaultTreeAdapterTypes.ChildNode, walk: Walk, divs: number): string {
  if ('tagName' in node) return cleanElement(node, walk, divs);
  if ('value' in node) return escapeText(node.value);

  return '';
}

function getLimitReason(walk: Walk): string | undefined {
  if (walk.elements > SLIDE_LIMITS.maxElementsPerSlide) {
    return `Slide has ${walk.elements} elements (limit is ${SLIDE_LIMITS.maxElementsPerSlide}).`;
  }

  if (walk.deepestDiv > SLIDE_LIMITS.maxDivNesting) {
    return `Slide nests <div> ${walk.deepestDiv} levels deep (limit is ${SLIDE_LIMITS.maxDivNesting}).`;
  }

  return walk.holdReason;
}

function holdSlide(
  holdReason: string,
  { diagnostics = [], html = '' }: { diagnostics?: SlideDiagnostic[]; html?: string } = {},
): SanitizedSlideResult {
  return {
    html,
    held: true,
    holdReason,
    diagnostics: [...diagnostics, { level: 'error', message: holdReason }],
  };
}

/**
 * Parses a slide and writes it again from the tags and attributes on the allow lists, so nothing
 * from the source is passed through. Slides over a limit are held. Runs in Node and the browser.
 */
export function sanitizeSlideHtml(rawHtml: string, slideId = 'slide'): SanitizedSlideResult {
  if (rawHtml.length > SLIDE_LIMITS.maxSlideHtmlLength) return holdSlide(TOO_BIG_REASON);

  const slide = parseSlide(rawHtml);

  if (!slide) return holdSlide(PARSE_LIMIT_REASON);

  const walk: Walk = {
    diagnostics: [],
    elements: 0,
    embeds: 0,
    deepestDiv: 0,
  };

  const content = cleanChildren(slide, walk, 0).trim();
  const html = /^<section\b/.test(content)
    ? content
    : `<section id="${escapeAttr(slideId)}">${content}</section>`;

  if (html.length > SLIDE_LIMITS.maxSlideHtmlLength) return holdSlide(TOO_BIG_REASON);

  const reason = getLimitReason(walk);

  return reason
    ? holdSlide(reason, { diagnostics: walk.diagnostics, html })
    : { html, held: false, diagnostics: walk.diagnostics };
}
