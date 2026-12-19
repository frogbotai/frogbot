import { sanitizeInlineStyle } from './css-scope.js';
import { resolveSlideIconName } from './icons.js';
import { SLIDE_LIMITS } from './schema.js';

export { sanitizeDeckCss, sanitizeInlineStyle, scopeDeckCss } from './css-scope.js';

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
  'aside',
  'x-shape',
  'x-icon',
  'x-connector',
  'x-embed',
]);

const FORBIDDEN_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'meta',
  'link',
  'base',
  'style',
  'title',
  'head',
  'html',
  'body',
  'canvas',
  'foreignobject',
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
  'title',
  'desc',
  'symbol',
  'use',
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
  'mpath',
]);

export type SlideDiagnostic = {
  level: 'warning' | 'error';
  message: string;
};

export type SanitizedSlideResult = {
  html: string;
  notes: string;
  held: boolean;
  holdReason?: string;
  diagnostics: SlideDiagnostic[];
  elementCount: number;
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

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeTagAttributes(
  tag: string,
  rawAttrs: string,
  diagnostics: SlideDiagnostic[],
): string {
  const attrRegex = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const kept: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';

    if (name.startsWith('on')) {
      diagnostics.push({ level: 'error', message: `Stripped event handler "${name}".` });
      continue;
    }

    if (name === 'style') {
      const cleanStyle = sanitizeInlineStyle(value);

      if (cleanStyle) kept.push(`style="${escapeAttr(cleanStyle)}"`);

      continue;
    }

    if (name === 'href') {
      if (tag === 'a') {
        if (isSafeHref(value)) {
          kept.push(`href="${escapeAttr(value)}"`);
          kept.push('target="_blank"');
          kept.push('rel="noopener noreferrer"');
        } else {
          diagnostics.push({
            level: 'warning',
            message: `Dropped unsafe link href "${value.slice(0, 40)}".`,
          });
        }
      }

      continue;
    }

    if (name === 'src') {
      if (tag === 'img') {
        if (isSafeImageSrc(value)) {
          kept.push(`src="${escapeAttr(value)}"`);
        } else {
          diagnostics.push({
            level: 'warning',
            message: `Dropped unsafe image src "${value.slice(0, 40)}".`,
          });
        }
      }

      continue;
    }

    if (
      name === 'id' ||
      name === 'class' ||
      name === 'lang' ||
      name === 'dir' ||
      name === 'hidden' ||
      name === 'alt' ||
      name === 'title' ||
      name === 'width' ||
      name === 'height' ||
      name === 'colspan' ||
      name === 'rowspan' ||
      name === 'viewbox' ||
      name === 'preserveaspectratio' ||
      name === 'xmlns' ||
      name === 'fill' ||
      name === 'stroke' ||
      name === 'stroke-width' ||
      name === 'role' ||
      name.startsWith('aria-') ||
      name.startsWith('data-') ||
      (tag === 'x-shape' && name === 'kind') ||
      (tag === 'x-icon' && name === 'name') ||
      (tag === 'x-connector' &&
        (name === 'x1' ||
          name === 'y1' ||
          name === 'x2' ||
          name === 'y2' ||
          name === 'head' ||
          name === 'head-start' ||
          name === 'head-end' ||
          name === 'route' ||
          name === 'bend' ||
          name === 'from'))
    ) {
      if (
        name === 'hidden' &&
        match[2] === undefined &&
        match[3] === undefined &&
        match[4] === undefined
      ) {
        kept.push('hidden');
      } else {
        const preservedName =
          name === 'viewbox'
            ? 'viewBox'
            : name === 'preserveaspectratio'
              ? 'preserveAspectRatio'
              : name;

        kept.push(`${preservedName}="${escapeAttr(value)}"`);
      }
    }
  }

  return kept.length ? ` ${kept.join(' ')}` : '';
}

/**
 * Regex-based structural sanitizer that works in both Node (unit tests / server validation) and
 * Browser environments. Enforces Claude Desktop Slides' untrusted-input boundary (`format.md:55`),
 * strips dangerous tags/handlers/URLs, extracts `<aside>` speaker notes, and holds invalid slides.
 */
export function sanitizeSlideHtml(rawHtml: string, slideId = 'slide'): SanitizedSlideResult {
  const diagnostics: SlideDiagnostic[] = [];

  if (!rawHtml || !rawHtml.trim()) {
    return {
      html: `<section id="${escapeAttr(slideId)}"></section>`,
      notes: '',
      held: false,
      diagnostics: [],
      elementCount: 0,
    };
  }

  if (rawHtml.length > SLIDE_LIMITS.maxSlideHtmlLength) {
    return {
      html: '',
      notes: '',
      held: true,
      holdReason: `Slide exceeds the ${Math.round(SLIDE_LIMITS.maxSlideHtmlLength / 1000)} KB size limit.`,
      diagnostics: [{ level: 'error', message: 'Slide HTML exceeds maximum size.' }],
      elementCount: 0,
    };
  }

  let notes = '';
  let working = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
  const asideMatch = /<aside\b[^>]*>([\s\S]*?)<\/aside>/i.exec(working);

  if (asideMatch) {
    notes = asideMatch[1]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim()
      .slice(0, SLIDE_LIMITS.maxNotesLength);

    working = working.replace(asideMatch[0], '');
  }

  const embeds: Array<{ token: string; style: string; payload: string }> = [];

  working = working.replace(
    /<x-embed\b([^>]*)>([\s\S]*?)<\/x-embed>/gi,
    (_full, attrs: string, inner: string) => {
      if (embeds.length >= SLIDE_LIMITS.maxEmbedsPerSlide) {
        diagnostics.push({
          level: 'warning',
          message: `Dropped <x-embed> past the ${SLIDE_LIMITS.maxEmbedsPerSlide}-per-slide limit.`,
        });

        return '';
      }

      if (inner.length > SLIDE_LIMITS.maxEmbedBytes) {
        diagnostics.push({
          level: 'warning',
          message: `Dropped <x-embed> over ${SLIDE_LIMITS.maxEmbedBytes} bytes.`,
        });

        return '';
      }

      const styleMatch = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const style = sanitizeInlineStyle(styleMatch?.[1] ?? styleMatch?.[2] ?? '');
      const token = `__FROGBOT_SLIDE_EMBED_${embeds.length}__`;

      embeds.push({ token, style, payload: inner });

      return token;
    },
  );

  for (const forbidden of FORBIDDEN_TAGS) {
    const tagRe = new RegExp(
      `<${forbidden}\\b[^>]*>[\\s\\S]*?<\\/${forbidden}>|<${forbidden}\\b[^>]*\\/?>`,
      'gi',
    );

    if (tagRe.test(working)) {
      if (forbidden === 'script' || forbidden === 'iframe' || forbidden === 'object') {
        diagnostics.push({
          level: 'error',
          message: `Disallowed <${forbidden}> tag removed outside <x-embed>.`,
        });
      } else {
        diagnostics.push({
          level: 'warning',
          message: `Removed unsupported <${forbidden}> tag.`,
        });
      }

      working = working.replace(tagRe, '');
    }
  }

  working = working.replace(
    /<svg\b([^>]*)>([\s\S]*?)<\/svg>/gi,
    (full, attrs: string, inner: string) => {
      if (full.length > SLIDE_LIMITS.maxSvgBytes) {
        diagnostics.push({
          level: 'warning',
          message: `Inline <svg> exceeded ${SLIDE_LIMITS.maxSvgBytes} bytes and was omitted.`,
        });

        return '';
      }

      if (/<(?:script|foreignobject)\b/i.test(inner)) {
        diagnostics.push({
          level: 'error',
          message: 'Inline <svg> contained disallowed <script> or <foreignObject>.',
        });

        return '';
      }

      const cleanInner = inner
        .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/\s+(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
        .replace(/<\/?([a-zA-Z][\w:-]*)/g, (tagMatch, tagName: string) => {
          if (!ALLOWED_SVG_TAGS.has(tagName.toLowerCase())) {
            return tagMatch.startsWith('</') ? '</g' : '<g';
          }

          return tagMatch;
        });

      const cleanAttrs = sanitizeTagAttributes('svg', attrs, diagnostics);

      return `<svg${cleanAttrs}>${cleanInner}</svg>`;
    },
  );

  let elementCount = 0;
  let divDepth = 0;
  let maxDivDepth = 0;
  let tableCells = 0;
  let holdReason: string | undefined;

  const svgs: string[] = [];

  working = working.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svgBlock) => {
    const token = `__FROGBOT_SLIDE_SVG_${svgs.length}__`;

    svgs.push(svgBlock);
    elementCount += 1;

    return token;
  });

  working = working.replace(
    /<(\/?)([a-zA-Z][\w-]*)([^>]*)(\/?)>/g,
    (_full, slash: string, rawTag: string, rawAttrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase();

      if (!ALLOWED_HTML_TAGS.has(tag)) {
        diagnostics.push({ level: 'warning', message: `Unsupported tag <${tag}> stripped.` });

        return '';
      }

      if (slash) {
        if (tag === 'div') divDepth = Math.max(0, divDepth - 1);

        return `</${tag}>`;
      }

      elementCount += 1;

      if (tag === 'div' && !selfClose) {
        divDepth += 1;
        maxDivDepth = Math.max(maxDivDepth, divDepth);
      }

      if (tag === 'td' || tag === 'th') {
        tableCells += 1;
      }

      if (tag === 'x-shape') {
        const kindMatch = /\bkind\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(rawAttrs);
        const kind = (kindMatch?.[1] ?? kindMatch?.[2] ?? 'rect').toLowerCase();

        if (!ALLOWED_SHAPE_SET.has(kind)) {
          holdReason = `Unknown <x-shape kind="${kind}">.`;
          diagnostics.push({ level: 'error', message: holdReason });
        }
      }

      if (tag === 'x-icon') {
        const nameMatch = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(rawAttrs);
        const iconName = nameMatch?.[1] ?? nameMatch?.[2] ?? '';

        if (iconName && !resolveSlideIconName(iconName)) {
          diagnostics.push({
            level: 'warning',
            message: `Unknown <x-icon name="${iconName}">; fell back to Star.`,
          });
        }
      }

      const cleanAttrs = sanitizeTagAttributes(tag, rawAttrs, diagnostics);

      return `<${tag}${cleanAttrs}${selfClose ? ' /' : ''}>`;
    },
  );

  if (elementCount > SLIDE_LIMITS.maxElementsPerSlide) {
    holdReason = `Slide has ${elementCount} elements (limit is ${SLIDE_LIMITS.maxElementsPerSlide}).`;
    diagnostics.push({ level: 'error', message: holdReason });
  } else if (maxDivDepth > SLIDE_LIMITS.maxDivNesting) {
    holdReason = `Slide nests <div> ${maxDivDepth} levels deep (limit is ${SLIDE_LIMITS.maxDivNesting}).`;
    diagnostics.push({ level: 'error', message: holdReason });
  } else if (tableCells > SLIDE_LIMITS.maxTableCells) {
    holdReason = `Slide has ${tableCells} table cells (limit is ${SLIDE_LIMITS.maxTableCells}).`;
    diagnostics.push({ level: 'error', message: holdReason });
  }

  svgs.forEach((svgBlock, idx) => {
    working = working.replace(`__FROGBOT_SLIDE_SVG_${idx}__`, svgBlock);
  });

  embeds.forEach((embed) => {
    const encoded = escapeAttr(embed.payload);

    working = working.replace(
      embed.token,
      `<x-embed style="${escapeAttr(embed.style)}" data-embed-srcdoc="${encoded}"></x-embed>`,
    );
  });

  const trimmed = working.trim();
  const hasSection = /^<section\b/i.test(trimmed);
  const finalHtml = hasSection
    ? trimmed
    : `<section id="${escapeAttr(slideId)}">${trimmed}</section>`;

  return {
    html: finalHtml,
    notes,
    held: Boolean(holdReason),
    holdReason,
    diagnostics,
    elementCount,
  };
}
