import PptxGenJS from 'pptxgenjs';

import { scopeDeckCss } from './css-scope.js';
import type { ExportFontMode, ExportOptions, ExportResult } from './export.js';
import { safeFileName, selectExportSlides } from './export.js';
import { hydrateSlideCustomElements } from './hydrate.js';
import { sanitizeSlideHtml } from './sanitizer.js';
import {
  extractSpeakerNotes,
  resolveSlideTransition,
  slideDimensions,
  type SlidesDeck,
} from './schema.js';
import { parseCssColorToHex } from './themes.js';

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

function mapFontFamily(rawFamily: string, mode: ExportFontMode, warnings: Set<string>): string {
  const primary = rawFamily
    .split(',')[0]
    ?.trim()
    .replace(/^["']|["']$/g, '');

  if (!primary) return 'Arial';

  if (mode === 'basic') {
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

  return primary;
}

function stripHash(hex: string | null | undefined, fallback = '141821'): string {
  if (!hex) return fallback;

  return hex.replace(/^#/, '').toUpperCase();
}

function pxToInches(px: number, canvasPx: number, slideInches: number): number {
  return (px / canvasPx) * slideInches;
}

function pxToPt(px: number, slideWidthPx: number, slideWidthInches: number): number {
  return Math.max(6, Math.round((px / slideWidthPx) * slideWidthInches * 72 * 10) / 10);
}

function transparency(cssColor: string): number {
  if (!cssColor || cssColor === 'transparent') return 100;

  const alpha = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/i.exec(cssColor)?.[1];

  return alpha ? Math.round((1 - Number(alpha)) * 100) : 0;
}

function isTransparent(cssColor: string): boolean {
  return transparency(cssColor) >= 99;
}

function backgroundColor(style: CSSStyleDeclaration): string {
  const image = style.backgroundImage;
  const stop = /gradient\(/i.test(image)
    ? image.match(/rgba?\([^)]+\)/gi)?.find((value) => !isTransparent(value))
    : undefined;

  const solid = isTransparent(style.backgroundColor) ? '' : style.backgroundColor;

  return stripHash(parseCssColorToHex(stop ?? solid), 'F8F7F4');
}

function mapTextAlign(align: string): 'left' | 'center' | 'right' | 'justify' {
  if (align === 'center') return 'center';

  if (align === 'right' || align === 'end') return 'right';

  if (align === 'justify') return 'justify';

  return 'left';
}

function svgElementToDataUri(svg: SVGSVGElement): string | null {
  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;

    if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    const xml = new XMLSerializer().serializeToString(clone);

    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(xml)))}`;
  } catch {
    return null;
  }
}

type PptxInstance = InstanceType<typeof PptxGenJS>;

type PptxSlide = ReturnType<PptxInstance['addSlide']>;

function exportElementToPptx(
  el: HTMLElement,
  sectionRect: DOMRect,
  pptSlide: PptxSlide,
  dims: { width: number; height: number; slideW: number; slideH: number },
  fontMode: ExportFontMode,
  warnings: Set<string>,
): void {
  const tag = el.tagName.toLowerCase();

  if (tag === 'aside' || tag === 'style' || tag === 'script') return;

  const cs = window.getComputedStyle(el);

  if (cs.display === 'none' || cs.visibility === 'hidden' || Number.parseFloat(cs.opacity) === 0) {
    return;
  }

  if (cs.mixBlendMode && cs.mixBlendMode !== 'normal') {
    warnings.add('mix-blend-mode has no PowerPoint equivalent and was exported normally.');
  }

  const rect = el.getBoundingClientRect();

  if (rect.width < 1 || rect.height < 1) return;

  const x = pxToInches(rect.left - sectionRect.left, dims.width, dims.slideW);
  const y = pxToInches(rect.top - sectionRect.top, dims.height, dims.slideH);
  const w = pxToInches(rect.width, dims.width, dims.slideW);
  const h = pxToInches(rect.height, dims.height, dims.slideH);

  if (tag === 'x-embed') {
    warnings.add('Interactive <x-embed> was replaced with a placeholder card in PPTX.');

    pptSlide.addShape('roundRect', {
      x,
      y,
      w,
      h,
      fill: { color: 'F1F5F9' },
      line: { color: 'CBD5E1', pt: 1 },
    });

    pptSlide.addText('Interactive web embed (view in HTML/Slides)', {
      x,
      y,
      w,
      h,
      fontSize: 11,
      color: '64748B',
      align: 'center',
      valign: 'middle',
    });

    return;
  }

  if (tag === 'table') {
    const tableRows = Array.from(el.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.cells).map((cell) => {
        const cellStyle = window.getComputedStyle(cell);
        const cellBg = parseCssColorToHex(cellStyle.backgroundColor);
        const cellColor = parseCssColorToHex(cellStyle.color);
        const isHeader = cell.tagName.toLowerCase() === 'th';

        return {
          text: (cell.innerText ?? cell.textContent)?.trim() ?? '',
          options: {
            fontFace: mapFontFamily(cellStyle.fontFamily, fontMode, warnings),
            fontSize: pxToPt(Number.parseFloat(cellStyle.fontSize) || 24, dims.width, dims.slideW),
            bold: isHeader || Number.parseInt(cellStyle.fontWeight, 10) >= 600,
            color: stripHash(cellColor, isHeader ? 'FFFFFF' : '141821'),
            fill:
              cellBg && !isTransparent(cellStyle.backgroundColor)
                ? { color: stripHash(cellBg) }
                : undefined,
            align: mapTextAlign(cellStyle.textAlign),
            valign: 'middle' as const,
          },
        };
      }),
    );

    if (tableRows.length > 0) {
      pptSlide.addTable(tableRows, {
        x,
        y,
        w,
        h,
        border: { type: 'solid', color: 'E2E5EC', pt: 0.75 },
      });
    }

    return;
  }

  if (tag === 'img') {
    const src = el.getAttribute('src');

    if (src) {
      try {
        pptSlide.addImage({
          ...(src.startsWith('data:') ? { data: src } : { path: src }),
          x,
          y,
          w,
          h,
        });
      } catch {
        warnings.add('An image could not be embedded in PPTX.');
      }
    }

    return;
  }

  if (tag === 'svg' || tag === 'x-icon' || tag === 'x-connector') {
    const svg = (tag === 'svg' ? el : el.querySelector('svg')) as SVGSVGElement | null;

    if (svg) {
      const dataUri = svgElementToDataUri(svg);

      if (dataUri) pptSlide.addImage({ data: dataUri, x, y, w, h });
    }

    return;
  }

  if (tag === 'x-shape') {
    const kind = el.getAttribute('kind') ?? 'rect';
    const bgHex = parseCssColorToHex(cs.backgroundColor);
    const borderHex = parseCssColorToHex(cs.borderColor);
    const borderW = Number.parseFloat(cs.borderTopWidth) || 0;
    const shapeMap: Record<string, PptxGenJS.SHAPE_NAME> = {
      rect: 'rect',
      rounded: 'roundRect',
      ellipse: 'ellipse',
      diamond: 'diamond',
      'arrow-right': 'rightArrow',
      'arrow-left': 'leftArrow',
      'arrow-up': 'upArrow',
      'arrow-down': 'downArrow',
      line: 'line',
    };

    pptSlide.addShape(shapeMap[kind] ?? 'rect', {
      x,
      y,
      w,
      h,
      fill:
        bgHex && !isTransparent(cs.backgroundColor)
          ? { color: stripHash(bgHex) }
          : { color: '2563EB' },
      line:
        borderW > 0 && borderHex
          ? { color: stripHash(borderHex), pt: Math.max(0.5, borderW * 0.5) }
          : undefined,
    });

    return;
  }

  if (tag === 'hr') {
    const color = parseCssColorToHex(cs.borderTopColor || cs.backgroundColor);

    pptSlide.addShape('line', {
      x,
      y: y + h / 2,
      w,
      h: 0.01,
      line: { color: stripHash(color, 'E2E5EC'), pt: 1 },
    });

    return;
  }

  if (['div', 'article', 'header', 'footer', 'span'].includes(tag)) {
    const bgHex = parseCssColorToHex(cs.backgroundColor);
    const borderW = Number.parseFloat(cs.borderTopWidth) || 0;
    const borderHex = parseCssColorToHex(cs.borderTopColor);
    const radius = Number.parseFloat(cs.borderTopLeftRadius) || 0;

    if ((bgHex && !isTransparent(cs.backgroundColor)) || (borderW > 0 && borderHex)) {
      pptSlide.addShape(radius >= 4 ? 'roundRect' : 'rect', {
        x,
        y,
        w,
        h,
        ...(radius >= 4
          ? { rectRadius: Math.min(0.4, radius / Math.min(rect.width, rect.height)) }
          : {}),
        ...(bgHex && !isTransparent(cs.backgroundColor)
          ? { fill: { color: stripHash(bgHex), transparency: transparency(cs.backgroundColor) } }
          : {}),
        ...(borderW > 0 && borderHex
          ? {
              line: {
                color: stripHash(borderHex),
                transparency: transparency(cs.borderTopColor),
                width: Math.max(0.25, pxToInches(borderW, dims.width, dims.slideW) * 72),
              },
            }
          : { line: { type: 'none' } }),
      });
    }

    if (cs.boxShadow && cs.boxShadow.includes('inset')) {
      warnings.add('Inset box-shadow has no PowerPoint equivalent and was skipped.');
    }
  }

  if (tag === 'ul' || tag === 'ol') {
    const items = Array.from(el.querySelectorAll<HTMLLIElement>(':scope > li'));
    const runs = items.map((li) => {
      const liStyle = window.getComputedStyle(li);
      const liColor = parseCssColorToHex(liStyle.color);

      return {
        text: (li.innerText ?? li.textContent)?.trim() ?? '',
        options: {
          bullet: tag === 'ol' ? ({ type: 'number' } as const) : true,
          fontFace: mapFontFamily(liStyle.fontFamily, fontMode, warnings),
          fontSize: pxToPt(Number.parseFloat(liStyle.fontSize) || 32, dims.width, dims.slideW),
          bold: Number.parseInt(liStyle.fontWeight, 10) >= 600,
          italic: liStyle.fontStyle === 'italic',
          color: stripHash(liColor),
          breakLine: true,
        },
      };
    });

    if (runs.length > 0) {
      pptSlide.addText(runs, {
        x,
        y,
        w,
        h: Math.max(h, 0.4),
        valign: 'top',
        margin: 0,
      });
    }

    return;
  }

  const isTextLeaf =
    el.children.length === 0 ||
    ['h1', 'h2', 'h3', 'h4', 'p', 'blockquote'].includes(tag) ||
    (Array.from(el.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    ) &&
      Array.from(el.children).every((child) =>
        child.matches('span, b, strong, i, em, a, br, u, s, small, code, mark, sub, sup'),
      ));

  if (isTextLeaf) {
    const text = (el.innerText ?? el.textContent)?.trim();

    if (!text) return;

    const colorHex = parseCssColorToHex(cs.color);
    const fontSizePt = pxToPt(Number.parseFloat(cs.fontSize) || 32, dims.width, dims.slideW);
    const bold = Number.parseInt(cs.fontWeight, 10) >= 600;
    const italic = cs.fontStyle === 'italic';
    const underline = cs.textDecorationLine.includes('underline');
    const strike = cs.textDecorationLine.includes('line-through');
    const anchor = tag === 'a' ? el : el.querySelector('a[href]');
    const linkUrl = anchor?.getAttribute('href') ?? undefined;

    const left = Number.parseFloat(cs.paddingLeft) || 0;
    const right = Number.parseFloat(cs.paddingRight) || 0;
    const top = Number.parseFloat(cs.paddingTop) || 0;
    const bottom = Number.parseFloat(cs.paddingBottom) || 0;
    const spacing = Number.parseFloat(cs.letterSpacing) || 0;
    const lineHeight = Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize) * 1.2;
    const singleLine = rect.height - top - bottom <= lineHeight + 2 && !text.includes('\n');
    const align = mapTextAlign(cs.textAlign);
    const textX = x + pxToInches(left, dims.width, dims.slideW);
    const textWidth = Math.max(w - pxToInches(left + right, dims.width, dims.slideW), 0.05);
    const room = align === 'right' ? textX : dims.slideW - textX - textWidth;
    const extra =
      singleLine && (align === 'left' || align === 'right')
        ? Math.max(0, Math.min(room, textWidth * 0.08, 0.25))
        : 0;

    pptSlide.addText(text, {
      x: align === 'right' ? textX - extra : textX,
      y: y + pxToInches(top, dims.height, dims.slideH),
      w: textWidth + extra,
      h: Math.max(h - pxToInches(top + bottom, dims.height, dims.slideH), 0.05),
      wrap: !singleLine,
      charSpacing: pxToInches(spacing, dims.width, dims.slideW) * 72,
      fontFace: mapFontFamily(cs.fontFamily, fontMode, warnings),
      fontSize: fontSizePt,
      bold,
      italic,
      ...(underline ? { underline: { style: 'sng' } } : {}),
      ...(strike ? { strike: 'sngStrike' } : {}),
      ...(linkUrl && /^https?:\/\//i.test(linkUrl) ? { hyperlink: { url: linkUrl } } : {}),
      color: stripHash(colorHex),
      align,
      valign: singleLine ? 'middle' : 'top',
      margin: 0,
    });

    return;
  }

  Array.from(el.children).forEach((child) =>
    exportElementToPptx(child as HTMLElement, sectionRect, pptSlide, dims, fontMode, warnings),
  );
}

/**
 * Exports the deck to PowerPoint (`.pptx`) using `pptxgenjs` by rendering each slide into a
 * hidden 1920×1080 (or 1440×1080) measurement host and converting measured DOM leaves into
 * native PowerPoint shapes, text boxes, tables, images, and speaker notes.
 */
export async function exportDeckToPptx(
  deck: SlidesDeck,
  options: ExportOptions = {},
): Promise<ExportResult> {
  const slides = selectExportSlides(deck, options.slideRange);
  const { width, height } = slideDimensions(deck.size);
  const is43 = deck.size === '4:3';
  const slideW = 10;
  const slideH = is43 ? 7.5 : 5.625;
  const fontMode: ExportFontMode = options.fontMode ?? 'current';
  const includeNotes = options.includeNotes !== false;
  const warnings = new Set<string>();

  const pptx = new PptxGenJS();

  pptx.title = options.title ?? deck.title ?? 'Presentation';
  pptx.defineLayout({ name: 'SLIDES_CANVAS', width: slideW, height: slideH });
  pptx.layout = 'SLIDES_CANVAS';

  const host = document.createElement('div');

  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed; left:-99999px; top:0; width:${width}px; height:${height}px; overflow:hidden; pointer-events:none; opacity:0;`;
  host.className = 'pptx-measure-host';

  const styleEl = document.createElement('style');

  styleEl.textContent = `
    .pptx-measure-host, .pptx-measure-host * { box-sizing: border-box; }
    .pptx-measure-host > section { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
    .pptx-measure-host > section > aside { display: none; }
    ${scopeDeckCss(deck.css, '.pptx-measure-host')}
  `;

  document.head.appendChild(styleEl);
  document.body.appendChild(host);

  try {
    if (document.fonts) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }

    for (let idx = 0; idx < slides.length; idx += 1) {
      const slideRecord = slides[idx];
      const sanitized = sanitizeSlideHtml(slideRecord.html, slideRecord.id);

      host.innerHTML = sanitized.html;
      hydrateSlideCustomElements(host, `pptx-${idx}`);

      const section = host.querySelector('section');

      if (!section) continue;

      const pptSlide = pptx.addSlide();
      const secRect = section.getBoundingClientRect();
      const secStyle = window.getComputedStyle(section);
      pptSlide.background = { color: backgroundColor(secStyle) };

      if (secStyle.backgroundImage && secStyle.backgroundImage !== 'none') {
        warnings.add('Slide background gradient/image simplified to solid background color.');
      }

      if (resolveSlideTransition(slideRecord) === 'magic') {
        warnings.add('Magic Move transition is not supported natively in PPTX export.');
      }

      Array.from(section.children).forEach((child) =>
        exportElementToPptx(
          child as HTMLElement,
          secRect,
          pptSlide,
          { width, height, slideW, slideH },
          fontMode,
          warnings,
        ),
      );

      if (includeNotes) {
        const notes = extractSpeakerNotes(slideRecord);

        if (notes) pptSlide.addNotes(notes);
      }
    }

    const filename = safeFileName(options.title ?? deck.title, 'pptx');

    await pptx.writeFile({ fileName: filename });

    return {
      filename,
      slideCount: slides.length,
      warnings: [...warnings],
    };
  } finally {
    host.remove();
    styleEl.remove();
  }
}
