import type PptxGenJS from 'pptxgenjs';

import type { ExportFontMode } from './export.js';
import { parseCssColorToHex } from './themes.js';

/** Where an element goes, and what every element of the slide shares. */
export type PptxContext = {
  slide: ReturnType<PptxGenJS['addSlide']>;
  origin: DOMRect;
  pxPerInch: number;
  slideWidth: number;
  fontMode: ExportFontMode;
  warnings: Set<string>;
};

type ElementWriter = (el: HTMLElement, cs: CSSStyleDeclaration, ctx: PptxContext) => void;

const BASIC_FONT_FALLBACKS: Record<string, string> = {
  'source serif 4': 'Georgia',
  'playfair display': 'Georgia',
  fraunces: 'Georgia',
  merriweather: 'Georgia',
  'roboto mono': 'Courier New',
  'jetbrains mono': 'Courier New',
  'fira code': 'Courier New',
  caveat: 'Comic Sans MS',
};

const SHAPE_NAMES: Record<string, PptxGenJS.SHAPE_NAME> = {
  rect: 'rect',
  rounded: 'roundRect',
  ellipse: 'ellipse',
  diamond: 'diamond',
  'arrow-right': 'rightArrow',
  'arrow-left': 'leftArrow',
  'arrow-up': 'upArrow',
  'arrow-down': 'downArrow',
};

const LINE_WIDTH = 4;
const BOX_TAGS = ['div', 'article', 'header', 'footer', 'span'];
const TEXT_TAGS = ['h1', 'h2', 'h3', 'h4', 'p', 'blockquote'];
const INLINE_TAGS = 'span, b, strong, i, em, a, br, u, s, small, code, mark, sub, sup';

function mapFontFamily(rawFamily: string, { fontMode, warnings }: PptxContext): string {
  const primary = rawFamily
    .split(',')[0]
    ?.trim()
    .replace(/^["']|["']$/g, '');

  if (!primary) return 'Arial';

  if (fontMode !== 'basic') return primary;

  const lower = primary.toLowerCase();
  const mapped =
    BASIC_FONT_FALLBACKS[lower] ??
    (lower.includes('serif') && !lower.includes('sans')
      ? 'Georgia'
      : lower.includes('mono')
        ? 'Courier New'
        : 'Arial');

  if (mapped.toLowerCase() !== lower) {
    warnings.add(`Font "${primary}" substituted with basic font "${mapped}".`);
  }

  return mapped;
}

/** A CSS color as PowerPoint writes it, such as `2563EB`. */
export function pptxColor(cssColor: string, fallback = '141821'): string {
  return parseCssColorToHex(cssColor)?.replace(/^#/, '').toUpperCase() ?? fallback;
}

function transparency(cssColor: string): number {
  if (!cssColor || cssColor === 'transparent') return 100;

  const alpha = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/i.exec(cssColor)?.[1];

  return alpha ? Math.round((1 - Number(alpha)) * 100) : 0;
}

export function isTransparent(cssColor: string): boolean {
  return transparency(cssColor) >= 99;
}

function isVisibleColor(cssColor: string): boolean {
  return parseCssColorToHex(cssColor) !== null && !isTransparent(cssColor);
}

function mapTextAlign(align: string): 'left' | 'center' | 'right' | 'justify' {
  if (align === 'center') return 'center';

  if (align === 'right' || align === 'end') return 'right';

  if (align === 'justify') return 'justify';

  return 'left';
}

function px(cssLength: string): number {
  return Number.parseFloat(cssLength) || 0;
}

function lineWidth(widthPx: number, ctx: PptxContext): number {
  return Math.max(0.25, (widthPx / ctx.pxPerInch) * 72);
}

function box(el: HTMLElement, { origin, pxPerInch }: PptxContext) {
  const rect = el.getBoundingClientRect();

  return {
    x: (rect.left - origin.left) / pxPerInch,
    y: (rect.top - origin.top) / pxPerInch,
    w: rect.width / pxPerInch,
    h: rect.height / pxPerInch,
  };
}

function textOf(el: HTMLElement): string {
  return (el.innerText ?? el.textContent)?.trim() ?? '';
}

function textStyle(cs: CSSStyleDeclaration, defaultSize: number, ctx: PptxContext) {
  const points = ((px(cs.fontSize) || defaultSize) / ctx.pxPerInch) * 72;

  return {
    fontFace: mapFontFamily(cs.fontFamily, ctx),
    fontSize: Math.max(6, Math.round(points * 10) / 10),
    bold: Number.parseInt(cs.fontWeight, 10) >= 600,
    color: pptxColor(cs.color),
  };
}

const addEmbed: ElementWriter = (el, _cs, ctx) => {
  const position = box(el, ctx);

  ctx.warnings.add('Interactive <x-embed> was replaced with a placeholder card in PPTX.');

  ctx.slide.addShape('roundRect', {
    ...position,
    fill: { color: 'F1F5F9' },
    line: { color: 'CBD5E1', width: 1 },
  });

  ctx.slide.addText('Interactive web embed (view in HTML/Slides)', {
    ...position,
    fontSize: 11,
    color: '64748B',
    align: 'center',
    valign: 'middle',
  });
};

const addTable: ElementWriter = (el, _cs, ctx) => {
  const rows = Array.from(el.querySelectorAll('tr'), (tr) =>
    Array.from(tr.cells, (cell) => {
      const cs = window.getComputedStyle(cell);
      const isHeader = cell.tagName === 'TH';
      const style = textStyle(cs, 24, ctx);

      return {
        text: textOf(cell),
        options: {
          ...style,
          bold: isHeader || style.bold,
          color: pptxColor(cs.color, isHeader ? 'FFFFFF' : undefined),
          fill: isVisibleColor(cs.backgroundColor)
            ? { color: pptxColor(cs.backgroundColor) }
            : undefined,
          align: mapTextAlign(cs.textAlign),
          valign: 'middle' as const,
        },
      };
    }),
  );

  if (rows.length === 0) return;

  ctx.slide.addTable(rows, {
    ...box(el, ctx),
    border: { type: 'solid', color: 'E2E5EC', pt: 0.75 },
  });
};

const addImage: ElementWriter = (el, _cs, ctx) => {
  const src = el.getAttribute('src');

  if (!src) return;

  try {
    ctx.slide.addImage({
      ...(src.startsWith('data:') ? { data: src } : { path: src }),
      ...box(el, ctx),
    });
  } catch {
    ctx.warnings.add('An image could not be embedded in PPTX.');
  }
};

const addSvg: ElementWriter = (el, cs, ctx) => {
  const svg = el.closest('svg') ?? el.querySelector('svg');

  if (!svg) return;

  const xml = new XMLSerializer().serializeToString(svg).replaceAll('currentColor', cs.color);
  const bytes = new TextEncoder().encode(xml);
  const base64 = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));

  ctx.slide.addImage({ data: `data:image/svg+xml;base64,${base64}`, ...box(el, ctx) });
};

const addShape: ElementWriter = (el, cs, ctx) => {
  const paint = (name: string) => {
    const value = cs.getPropertyValue(name).trim();

    return value === 'currentColor' ? cs.color : value;
  };

  const { x, y, w, h } = box(el, ctx);
  const kind = el.getAttribute('kind') ?? 'rect';
  const fill = paint('--shape-fill');
  const color = { color: pptxColor(fill, '2563EB'), transparency: transparency(fill) };

  if (kind === 'line') {
    ctx.slide.addShape('line', {
      x,
      y: y + h / 2,
      w,
      h: 0.01,
      line: { ...color, width: lineWidth(LINE_WIDTH, ctx) },
    });

    return;
  }

  const stroke = paint('--shape-stroke');
  const strokeWidth = px(cs.getPropertyValue('--shape-stroke-w'));

  ctx.slide.addShape(SHAPE_NAMES[kind] ?? 'rect', {
    x,
    y,
    w,
    h,
    fill: color,
    line:
      strokeWidth > 0 && isVisibleColor(stroke)
        ? {
            color: pptxColor(stroke),
            transparency: transparency(stroke),
            width: lineWidth(strokeWidth, ctx),
          }
        : undefined,
  });
};

const addRule: ElementWriter = (el, cs, ctx) => {
  const { x, y, w, h } = box(el, ctx);
  const color = px(cs.borderTopWidth) > 0 ? cs.borderTopColor : cs.backgroundColor;

  ctx.slide.addShape('line', {
    x,
    y: y + h / 2,
    w,
    h: 0.01,
    line: { color: pptxColor(color, 'E2E5EC'), width: 1 },
  });
};

const addList: ElementWriter = (el, _cs, ctx) => {
  const bullet = el.tagName === 'OL' ? ({ type: 'number' } as const) : true;
  const items = Array.from(el.querySelectorAll<HTMLElement>(':scope > li'), (li) => {
    const cs = window.getComputedStyle(li);

    return {
      text: textOf(li),
      options: {
        ...textStyle(cs, 32, ctx),
        bullet,
        italic: cs.fontStyle === 'italic',
        breakLine: true,
      },
    };
  });

  if (items.length === 0) return;

  const position = box(el, ctx);

  ctx.slide.addText(items, {
    ...position,
    h: Math.max(position.h, 0.4),
    valign: 'top',
    margin: 0,
  });
};

const addBox: ElementWriter = (el, cs, ctx) => {
  const hasFill = isVisibleColor(cs.backgroundColor);
  const borderWidth = px(cs.borderTopWidth);
  const hasBorder = borderWidth > 0 && parseCssColorToHex(cs.borderTopColor) !== null;

  if (cs.boxShadow?.includes('inset')) {
    ctx.warnings.add('Inset box-shadow has no PowerPoint equivalent and was skipped.');
  }

  if (!hasFill && !hasBorder) return;

  const radius = px(cs.borderTopLeftRadius);
  const { width, height } = el.getBoundingClientRect();
  const isRounded = radius >= 4;

  ctx.slide.addShape(isRounded ? 'roundRect' : 'rect', {
    ...box(el, ctx),
    ...(isRounded ? { rectRadius: Math.min(0.4, radius / Math.min(width, height)) } : {}),
    ...(hasFill
      ? {
          fill: {
            color: pptxColor(cs.backgroundColor),
            transparency: transparency(cs.backgroundColor),
          },
        }
      : {}),
    line: hasBorder
      ? {
          color: pptxColor(cs.borderTopColor),
          transparency: transparency(cs.borderTopColor),
          width: lineWidth(borderWidth, ctx),
        }
      : { type: 'none' },
  });
};

function isText(el: HTMLElement): boolean {
  if (el.children.length === 0 || TEXT_TAGS.includes(el.tagName.toLowerCase())) return true;

  return (
    Array.from(el.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    ) && Array.from(el.children).every((child) => child.matches(INLINE_TAGS))
  );
}

const addText: ElementWriter = (el, cs, ctx) => {
  const text = textOf(el);

  if (!text) return;

  const { x, y, w, h } = box(el, ctx);
  const inches = (length: string) => px(length) / ctx.pxPerInch;
  const lineHeight = px(cs.lineHeight) || px(cs.fontSize) * 1.2;
  const textHeight = el.getBoundingClientRect().height - px(cs.paddingTop) - px(cs.paddingBottom);

  const singleLine = textHeight <= lineHeight + 2 && !text.includes('\n');
  const align = mapTextAlign(cs.textAlign);
  const left = x + inches(cs.paddingLeft);
  const width = Math.max(w - inches(cs.paddingLeft) - inches(cs.paddingRight), 0.05);
  const room = align === 'right' ? left : ctx.slideWidth - left - width;
  const extra =
    singleLine && (align === 'left' || align === 'right')
      ? Math.max(0, Math.min(room, width * 0.08, 0.25))
      : 0;

  const link = el.closest('a[href]') ?? el.querySelector('a[href]');
  const url = link?.getAttribute('href') ?? '';

  ctx.slide.addText(text, {
    x: align === 'right' ? left - extra : left,
    y: y + inches(cs.paddingTop),
    w: width + extra,
    h: Math.max(h - inches(cs.paddingTop) - inches(cs.paddingBottom), 0.05),
    wrap: !singleLine,
    charSpacing: inches(cs.letterSpacing) * 72,
    ...textStyle(cs, 32, ctx),
    italic: cs.fontStyle === 'italic',
    ...(cs.textDecorationLine.includes('underline') ? { underline: { style: 'sng' } } : {}),
    ...(cs.textDecorationLine.includes('line-through') ? { strike: 'sngStrike' } : {}),
    ...(/^https?:\/\//i.test(url) ? { hyperlink: { url } } : {}),
    align,
    valign: singleLine ? 'middle' : 'top',
    margin: 0,
  });
};

const WRITERS: Record<string, ElementWriter> = {
  'x-embed': addEmbed,
  table: addTable,
  img: addImage,
  svg: addSvg,
  'x-icon': addSvg,
  'x-connector': addSvg,
  'x-shape': addShape,
  hr: addRule,
  ul: addList,
  ol: addList,
};

function isDrawn(el: HTMLElement, cs: CSSStyleDeclaration): boolean {
  const { width, height } = el.getBoundingClientRect();

  return (
    !['aside', 'style', 'script'].includes(el.tagName.toLowerCase()) &&
    cs.display !== 'none' &&
    cs.visibility !== 'hidden' &&
    Number.parseFloat(cs.opacity) !== 0 &&
    width >= 1 &&
    height >= 1
  );
}

/** Adds an element of the measured slide, and everything inside it, to the PowerPoint slide. */
export function addElement(el: HTMLElement, ctx: PptxContext): void {
  const tag = el.tagName.toLowerCase();
  const cs = window.getComputedStyle(el);

  if (!isDrawn(el, cs)) return;

  if (cs.mixBlendMode && cs.mixBlendMode !== 'normal') {
    ctx.warnings.add('mix-blend-mode has no PowerPoint equivalent and was exported normally.');
  }

  const write = WRITERS[tag];

  if (write) {
    write(el, cs, ctx);

    return;
  }

  if (BOX_TAGS.includes(tag)) addBox(el, cs, ctx);

  if (isText(el)) {
    addText(el, cs, ctx);

    return;
  }

  for (const child of el.children) addElement(child as HTMLElement, ctx);
}
