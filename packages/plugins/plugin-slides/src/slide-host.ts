import { scopeDeckCss } from './css-scope.js';
import { hydrateSlideCustomElements } from './hydrate.js';
import { sanitizeSlideHtml } from './sanitizer.js';
import { slideDimensions, type SlideRecord, type SlidesDeck } from './schema.js';

/** The slide frame, followed by the deck's own CSS, for slides placed directly inside `selector`. */
export function slideCss(deck: SlidesDeck, selector: string): string {
  const { width, height } = slideDimensions(deck.size);

  return `${selector} > section { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
    ${selector} > section > aside { display: none; }
    ${scopeDeckCss(deck.css, selector)}`;
}

/** Draws slides off screen, so an export can read the shapes and styles the editor shows. */
export function openSlideHost(deck: SlidesDeck) {
  const { width, height } = slideDimensions(deck.size);
  const host = document.createElement('div');
  const style = document.createElement('style');

  host.className = 'slide-host';
  host.inert = true;
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed; left:-99999px; top:0; width:${width}px; height:${height}px; overflow:hidden; pointer-events:none; opacity:0;`;
  style.textContent = `.slide-host, .slide-host * { box-sizing: border-box; }
    ${slideCss(deck, '.slide-host')}`;

  document.head.append(style);
  document.body.append(host);

  return {
    /** Replaces the slide on the host. `scopeId` keeps the ids of its drawings unique. */
    show(slide: SlideRecord, scopeId: string): HTMLElement {
      host.innerHTML = sanitizeSlideHtml(slide.html, slide.id).html;
      hydrateSlideCustomElements(host, scopeId);

      return host;
    },
    close(): void {
      host.remove();
      style.remove();
    },
  };
}

/** The markup of each slide as the editor shows it. */
export function renderSlides(deck: SlidesDeck, slides: SlideRecord[]): string[] {
  const host = openSlideHost(deck);

  try {
    return slides.map((slide, idx) => host.show(slide, `export-${idx}`).innerHTML);
  } finally {
    host.close();
  }
}
