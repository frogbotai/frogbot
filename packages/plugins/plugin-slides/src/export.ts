import { hydrateSlideHtmlString } from './hydrate.js';
import { sanitizeSlideHtml, scopeDeckCss } from './sanitizer.js';
import {
  extractSlideTitle,
  extractSpeakerNotes,
  isSlideSkipped,
  resolveSlideTransition,
  slideDimensions,
  type SlideRecord,
  type SlidesDeck,
} from './schema.js';

export type ExportFontMode = 'current' | 'basic';

export type ExportOptions = {
  title?: string | null;
  fontMode?: ExportFontMode;
  includeNotes?: boolean;
  /** Optional 1-based slide range string such as `"1-3, 5"`. Omit for all non-skipped slides. */
  slideRange?: string;
};

export type ExportResult = {
  filename: string;
  slideCount: number;
  warnings: string[];
};

/** Builds a filesystem-safe download filename from a deck title and extension. */
export function safeFileName(title: string | null | undefined, ext: string): string {
  const base =
    (title ?? 'presentation')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'presentation';

  return `${base}.${ext}`;
}

/** Parses a 1-based slide range string like `"1-3, 5, 7-9"` into 0-based indices. */
export function parseSlideRange(range: string | undefined, total: number): number[] {
  if (!range || !range.trim()) {
    return Array.from({ length: total }, (_, i) => i);
  }

  const picked = new Set<number>();
  const parts = range.split(',');

  for (const rawPart of parts) {
    const part = rawPart.trim();

    if (!part) continue;

    const dash = /^(\d+)\s*-\s*(\d+)$/.exec(part);

    if (dash) {
      const start = Math.max(1, Number.parseInt(dash[1], 10));
      const end = Math.min(total, Number.parseInt(dash[2], 10));

      for (let i = start; i <= end; i += 1) picked.add(i - 1);

      continue;
    }

    const single = /^(\d+)$/.exec(part);

    if (single) {
      const idx = Number.parseInt(single[1], 10);

      if (idx >= 1 && idx <= total) picked.add(idx - 1);
    }
  }

  return [...picked].sort((a, b) => a - b);
}

/** Selects non-skipped slides matching `slideRange`. */
export function selectExportSlides(deck: SlidesDeck, slideRange?: string): SlideRecord[] {
  const indices = parseSlideRange(slideRange, deck.slides.length);

  return indices
    .map((idx) => deck.slides[idx])
    .filter((slide): slide is SlideRecord => Boolean(slide) && !isSlideSkipped(slide));
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function googleFontLinksHtml(deck: SlidesDeck): string {
  if (!deck.faces) return '';

  return Object.values(deck.faces)
    .filter((face) => face.href && face.href.startsWith('https://fonts.googleapis.com/css2?'))
    .map((face) => `<link rel="stylesheet" href="${escapeHtmlAttr(face.href!)}">`)
    .join('\n  ');
}

/**
 * Builds a self-contained single-file interactive HTML deck matching Claude Slides' web-page
 * export (`export.js:2131:23040`): keyboard nav, fragment stepping, `f` fullscreen, `n` speaker
 * notes popup window, `b`/`w` blank screen, and `#N` hash navigation.
 */
export function buildStandaloneHtml(
  deck: SlidesDeck,
  options: ExportOptions = {},
): {
  html: string;
  slideCount: number;
  warnings: string[];
} {
  const slides = selectExportSlides(deck, options.slideRange);
  const { width, height } = slideDimensions(deck.size);
  const title = options.title ?? deck.title ?? 'Presentation';
  const warnings: string[] = [];

  const slideMarkup = slides
    .map((slide, idx) => {
      const sanitized = sanitizeSlideHtml(slide.html, slide.id);
      const hydrated = hydrateSlideHtmlString(sanitized.html, `exp-${idx}`);
      const notes = options.includeNotes === false ? '' : extractSpeakerNotes(slide);
      const heading = extractSlideTitle(slide, idx);
      const transition = resolveSlideTransition(slide);

      return `<div class="deck-slide" data-index="${idx}" data-slide-id="${escapeHtmlAttr(slide.id)}" data-title="${escapeHtmlAttr(heading)}" data-transition="${escapeHtmlAttr(transition)}" data-speaker-notes="${escapeHtmlAttr(notes)}">${hydrated}</div>`;
    })
    .join('\n');

  const scopedCss = deck.css ? scopeDeckCss(deck.css, '.deck-slide') : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtmlAttr(title)}</title>
  ${googleFontLinksHtml(deck)}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0c0e14; color: #fff; overflow: hidden; font-family: system-ui, -apple-system, sans-serif; }
    .viewport { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; }
    .stage { position: relative; width: ${width}px; height: ${height}px; transform-origin: center center; overflow: hidden; box-shadow: 0 24px 80px rgba(0,0,0,.45); }
    .deck-slide { position: absolute; inset: 0; width: ${width}px; height: ${height}px; opacity: 0; pointer-events: none; transition: opacity 320ms cubic-bezier(0.33,0.01,0.2,1), transform 420ms cubic-bezier(0.33,0.01,0.2,1); }
    .deck-slide.active { opacity: 1; pointer-events: auto; }
    .deck-slide > section { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
    .deck-slide > section > aside { display: none; }
    .deck-slide .fragment { opacity: 0; transform: translateY(18px); transition: opacity 260ms ease, transform 260ms ease; }
    .deck-slide .fragment.visible { opacity: 1; transform: none; }
    .blank-overlay { position: fixed; inset: 0; z-index: 40; display: none; }
    .blank-overlay.black { display: block; background: #000; }
    .blank-overlay.white { display: block; background: #fff; }
    .hud { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 30; display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-radius: 999px; background: rgba(18,20,28,.82); backdrop-filter: blur(12px); color: #f4f4f6; font-size: 13px; opacity: 0.25; transition: opacity 180ms ease; }
    .hud:hover, .hud:focus-within { opacity: 1; }
    .hud button { background: transparent; border: 1px solid rgba(255,255,255,.18); color: inherit; border-radius: 999px; padding: 4px 10px; cursor: pointer; font-size: 12px; }
    .hud button:hover { background: rgba(255,255,255,.12); }
    @page { size: ${width}px ${height}px; margin: 0; }
    @media print {
      html, body { overflow: visible; background: #fff; }
      .hud, .blank-overlay { display: none !important; }
      .viewport { position: static; display: block; }
      .stage { width: auto; height: auto; transform: none !important; box-shadow: none; overflow: visible; }
      .deck-slide { position: relative; opacity: 1 !important; pointer-events: auto; break-after: page; page-break-after: always; }
      .deck-slide .fragment { opacity: 1 !important; transform: none !important; }
    }
    ${scopedCss}
  </style>
</head>
<body>
  <div class="viewport">
    <div class="stage" id="stage">
      ${slideMarkup}
    </div>
  </div>
  <div class="blank-overlay" id="blank"></div>
  <div class="hud" role="toolbar" aria-label="Presentation controls">
    <button type="button" id="prevBtn" aria-label="Previous slide">&larr;</button>
    <span id="counter">1 / ${slides.length}</span>
    <button type="button" id="nextBtn" aria-label="Next slide">&rarr;</button>
    <button type="button" id="notesBtn" title="Speaker notes (N)">Notes</button>
    <button type="button" id="fsBtn" title="Fullscreen (F)">Fullscreen</button>
  </div>
  <script>
    (function () {
      const slides = Array.from(document.querySelectorAll('.deck-slide'));
      const stage = document.getElementById('stage');
      const counter = document.getElementById('counter');
      const blank = document.getElementById('blank');
      const W = ${width}, H = ${height};
      let current = Math.max(0, Math.min(slides.length - 1, (parseInt(location.hash.replace('#', ''), 10) || 1) - 1));
      let notesWin = null;
      function fit() {
        const s = Math.min(window.innerWidth / W, window.innerHeight / H);
        stage.style.transform = 'scale(' + s + ')';
      }
      function fragmentsOf(el) {
        return Array.from(el.querySelectorAll('.fragment'));
      }
      function updateNotes() {
        if (!notesWin || notesWin.closed) return;
        const slide = slides[current];
        const next = slides[current + 1];
        const body = notesWin.document.getElementById('notes-body');
        const head = notesWin.document.getElementById('notes-head');
        const up = notesWin.document.getElementById('notes-next');
        if (head) head.textContent = 'Speaker notes · ' + (current + 1) + ' / ' + slides.length;
        if (body) body.textContent = (slide && slide.dataset.speakerNotes) || 'No speaker notes on this slide.';
        if (up) up.textContent = next ? 'Up next: ' + (next.dataset.title || ('Slide ' + (current + 2))) : 'End of presentation';
      }
      function render() {
        slides.forEach((s, i) => s.classList.toggle('active', i === current));
        counter.textContent = (current + 1) + ' / ' + slides.length;
        history.replaceState(null, '', '#' + (current + 1));
        updateNotes();
      }
      function stepNext() {
        const hidden = fragmentsOf(slides[current]).filter(f => !f.classList.contains('visible'));
        if (hidden.length > 0) {
          hidden[0].classList.add('visible');
          return;
        }
        if (current < slides.length - 1) {
          current += 1;
          fragmentsOf(slides[current]).forEach(f => f.classList.remove('visible'));
          render();
        }
      }
      function stepPrev() {
        const shown = fragmentsOf(slides[current]).filter(f => f.classList.contains('visible'));
        if (shown.length > 0) {
          shown[shown.length - 1].classList.remove('visible');
          return;
        }
        if (current > 0) {
          current -= 1;
          fragmentsOf(slides[current]).forEach(f => f.classList.add('visible'));
          render();
        }
      }
      function openNotes() {
        if (notesWin && !notesWin.closed) { notesWin.focus(); return; }
        notesWin = window.open('', 'slides-speaker-notes', 'width=520,height=420');
        if (!notesWin) return;
        notesWin.document.write('<!doctype html><title>Speaker notes</title><style>body{margin:0;padding:24px;font:18px/1.6 system-ui,sans-serif;background:#11131a;color:#f5f6fa}#notes-head{font-size:13px;opacity:.7;margin-bottom:12px}#notes-body{white-space:pre-wrap}#notes-next{margin-top:24px;padding-top:12px;border-top:1px solid rgba(255,255,255,.12);font-size:14px;opacity:.75}</style><div id="notes-head"></div><div id="notes-body"></div><div id="notes-next"></div>');
        notesWin.document.close();
        updateNotes();
      }
      document.getElementById('prevBtn').onclick = stepPrev;
      document.getElementById('nextBtn').onclick = stepNext;
      document.getElementById('notesBtn').onclick = openNotes;
      document.getElementById('fsBtn').onclick = () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      };
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (blank.className !== 'blank-overlay') { blank.className = 'blank-overlay'; return; }
          if (notesWin && !notesWin.closed) { notesWin.close(); return; }
        }
        if (e.key === 'b' || e.key === 'B' || e.key === '.') { blank.className = blank.classList.contains('black') ? 'blank-overlay' : 'blank-overlay black'; return; }
        if (e.key === 'w' || e.key === 'W' || e.key === ',') { blank.className = blank.classList.contains('white') ? 'blank-overlay' : 'blank-overlay white'; return; }
        if (e.key === 'f' || e.key === 'F') {
          if (document.fullscreenElement) document.exitFullscreen();
          else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
          return;
        }
        if (e.key === 'n' || e.key === 'N') { openNotes(); return; }
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown' || e.key === 'Enter') { e.preventDefault(); stepNext(); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'Backspace' || e.key === 'PageUp') { e.preventDefault(); stepPrev(); return; }
        if (e.key === 'Home') { current = 0; render(); return; }
        if (e.key === 'End') { current = slides.length - 1; render(); return; }
        if (e.key >= '1' && e.key <= '9') {
          const target = parseInt(e.key, 10) - 1;
          if (target < slides.length) { current = target; render(); }
        }
      });
      window.addEventListener('resize', fit);
      fit();
      render();
    })();
  </script>
</body>
</html>`;

  return { html, slideCount: slides.length, warnings };
}

/** Downloads the deck as a single interactive `.html` presentation file. */
export function exportDeckToHtml(deck: SlidesDeck, options: ExportOptions = {}): ExportResult {
  const { html, slideCount, warnings } = buildStandaloneHtml(deck, options);
  const filename = safeFileName(options.title ?? deck.title, 'html');

  triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), filename);

  return { filename, slideCount, warnings };
}

/** Opens a print-ready 16:9 / 4:3 window with `@page` sizing for Save as PDF. */
export function exportDeckToPdf(deck: SlidesDeck, options: ExportOptions = {}): ExportResult {
  const slides = selectExportSlides(deck, options.slideRange);
  const { width, height } = slideDimensions(deck.size);
  const title = options.title ?? deck.title ?? 'Presentation';
  const warnings: string[] = [];

  const pages = slides
    .map((slide, idx) => {
      const sanitized = sanitizeSlideHtml(slide.html, slide.id);
      const hydrated = hydrateSlideHtmlString(sanitized.html, `pdf-${idx}`);
      const notesText = options.includeNotes ? extractSpeakerNotes(slide) : '';
      const notes = notesText
        ? `<div class="pdf-notes"><h3>Speaker notes</h3><p>${escapeHtmlAttr(notesText)}</p></div>`
        : '';

      return `<div class="pdf-slide">${hydrated}</div>${notes}`;
    })
    .join('\n');

  const scopedCss = deck.css ? scopeDeckCss(deck.css, '.pdf-slide') : '';
  const win = window.open('', '_blank', 'width=1024,height=720');

  if (!win) {
    warnings.push('Pop-up blocked — allow pop-ups or download as Web page (.html) and print.');

    return { filename: safeFileName(title, 'pdf'), slideCount: slides.length, warnings };
  }

  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtmlAttr(title)}</title>
  ${googleFontLinksHtml(deck)}
  <style>
    *, *::before, *::after { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #fff; }
    @page { size: ${width}px ${height}px; margin: 0; }
    .pdf-slide { width: ${width}px; height: ${height}px; overflow: hidden; position: relative; break-after: page; page-break-after: always; }
    .pdf-slide > section { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
    .pdf-slide > section > aside { display: none; }
    .pdf-slide .fragment { opacity: 1 !important; transform: none !important; }
    .pdf-notes { width: ${width}px; min-height: ${height}px; padding: 96px 128px; font: 28px/1.6 system-ui, sans-serif; color: #1a1f2e; break-after: page; page-break-after: always; }
    .pdf-notes h3 { margin: 0 0 24px; font-size: 32px; color: #525b6c; }
    .pdf-notes p { white-space: pre-wrap; margin: 0; }
    ${scopedCss}
  </style>
</head>
<body>
  ${pages}
  <script>
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`);

  win.document.close();

  return { filename: safeFileName(title, 'pdf'), slideCount: slides.length, warnings };
}

/** Renders a single slide at full 1920×1080 / 1440×1080 into a PNG via SVG foreignObject -> Canvas. */
export async function exportSlideToPng(
  deck: SlidesDeck,
  slideIndex: number,
  title?: string | null,
): Promise<ExportResult> {
  const slide = deck.slides[slideIndex];
  const { width, height } = slideDimensions(deck.size);
  const warnings: string[] = [];

  if (!slide) {
    return {
      filename: safeFileName(title ?? deck.title, 'png'),
      slideCount: 0,
      warnings: ['No slide selected.'],
    };
  }

  const sanitized = sanitizeSlideHtml(slide.html, slide.id);
  const hydrated = hydrateSlideHtmlString(sanitized.html, `png-${slideIndex}`);
  const scopedCss = deck.css ? scopeDeckCss(deck.css, '.png-root') : '';
  const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <foreignObject width="100%" height="100%">
      <div xmlns="http://www.w3.org/1999/xhtml" class="png-root" style="width:${width}px;height:${height}px;overflow:hidden;position:relative">
        <style>*,*::before,*::after{box-sizing:border-box}.png-root>section{position:relative;width:${width}px;height:${height}px;overflow:hidden}.png-root>section>aside{display:none}${scopedCss}</style>
        ${hydrated}
      </div>
    </foreignObject>
  </svg>`;

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();

      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not rasterize slide SVG.'));
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');

    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('PNG encode failed.'))),
        'image/png',
      );
    });

    const filename = safeFileName(
      `${title ?? deck.title ?? 'slide'}-slide-${slideIndex + 1}`,
      'png',
    );

    triggerDownload(pngBlob, filename);

    return { filename, slideCount: 1, warnings };
  } catch {
    warnings.push('Cross-origin image prevented PNG rasterization; exported SVG instead.');

    const filename = safeFileName(
      `${title ?? deck.title ?? 'slide'}-slide-${slideIndex + 1}`,
      'svg',
    );

    triggerDownload(svgBlob, filename);

    return { filename, slideCount: 1, warnings };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export { exportDeckToPptx } from './export-pptx.js';
