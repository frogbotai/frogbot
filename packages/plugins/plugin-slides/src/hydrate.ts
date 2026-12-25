import { slideIconSvgMarkup } from './icons.js';
import { ALLOWED_SHAPE_KINDS, type SlideShapeKind } from './sanitizer.js';

const ALLOWED_SHAPE_SET = new Set<string>(ALLOWED_SHAPE_KINDS);

function parseNum(value: string | null, fallback = 0): number {
  if (!value) return fallback;

  const parsed = Number.parseFloat(value);

  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Builds crisp SVG markup for `<x-shape kind="...">`. */
export function renderShapeSvg(kind: SlideShapeKind): string {
  switch (kind) {
    case 'rect':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><rect x="1" y="1" width="98" height="98" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'rounded':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><rect x="1" y="1" width="98" height="98" rx="14" ry="14" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'ellipse':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><ellipse cx="50" cy="50" rx="49" ry="49" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'diamond':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><polygon points="50,2 98,50 50,98 2,50" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'arrow-right':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><polygon points="0,28 60,28 60,4 100,50 60,96 60,72 0,72" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'arrow-left':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><polygon points="100,28 40,28 40,4 0,50 40,96 40,72 100,72" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'arrow-up':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><polygon points="28,100 28,40 4,40 50,0 96,40 72,40 72,100" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'arrow-down':
      return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><polygon points="28,0 28,60 4,60 50,100 96,60 72,60 72,0" fill="var(--shape-fill, currentColor)" stroke="var(--shape-stroke, none)" stroke-width="var(--shape-stroke-w, 0)" vector-effect="non-scaling-stroke" /></svg>';
    case 'line':
      return '<svg viewBox="0 0 100 10" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true"><line x1="0" y1="5" x2="100" y2="5" stroke="var(--shape-fill, currentColor)" stroke-width="4" vector-effect="non-scaling-stroke" /></svg>';
  }
}

/** Builds crisp SVG connector markup for `<x-connector ...>`. */
export function renderConnectorSvg(attrs: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  route?: string;
  head?: string;
  headStart?: string;
  headEnd?: string;
  strokeWidth: number;
  dashed?: boolean;
  markerId: string;
}): { svg: string; left: number; top: number; width: number; height: number } {
  const pad = Math.max(16, attrs.strokeWidth * 4);
  const minX = Math.min(attrs.x1, attrs.x2) - pad;
  const minY = Math.min(attrs.y1, attrs.y2) - pad;
  const maxX = Math.max(attrs.x1, attrs.x2) + pad;
  const maxY = Math.max(attrs.y1, attrs.y2) + pad;
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const lx1 = attrs.x1 - minX;
  const ly1 = attrs.y1 - minY;
  const lx2 = attrs.x2 - minX;
  const ly2 = attrs.y2 - minY;
  const route = attrs.route ?? 'straight';

  let d: string;

  if (route === 'hv') {
    d = `M ${lx1} ${ly1} L ${lx2} ${ly1} L ${lx2} ${ly2}`;
  } else if (route === 'vh') {
    d = `M ${lx1} ${ly1} L ${lx1} ${ly2} L ${lx2} ${ly2}`;
  } else if (route === 'elbow') {
    const midX = (lx1 + lx2) / 2;

    d = `M ${lx1} ${ly1} L ${midX} ${ly1} L ${midX} ${ly2} L ${lx2} ${ly2}`;
  } else {
    d = `M ${lx1} ${ly1} L ${lx2} ${ly2}`;
  }

  const startStyle = attrs.headStart ?? (attrs.head === 'both' ? 'filled' : 'none');
  const endStyle = attrs.headEnd ?? (attrs.head === 'none' ? 'none' : 'filled');
  const sw = Math.min(32, Math.max(1, attrs.strokeWidth));
  const defs: string[] = [];

  if (endStyle !== 'none') {
    const shape =
      endStyle === 'open'
        ? '<path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />'
        : '<polygon points="0,1 10,5 0,9" fill="currentColor" />';

    defs.push(
      `<marker id="${attrs.markerId}-end" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">${shape}</marker>`,
    );
  }

  if (startStyle !== 'none') {
    const shape =
      startStyle === 'open'
        ? '<path d="M 9 1 L 1 5 L 9 9" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />'
        : '<polygon points="10,1 0,5 10,9" fill="currentColor" />';

    defs.push(
      `<marker id="${attrs.markerId}-start" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="6" markerHeight="6" orient="auto">${shape}</marker>`,
    );
  }

  const dashAttr = attrs.dashed ? ' stroke-dasharray="10 8"' : '';
  const mStart = startStyle !== 'none' ? ` marker-start="url(#${attrs.markerId}-start)"` : '';
  const mEnd = endStyle !== 'none' ? ` marker-end="url(#${attrs.markerId}-end)"` : '';

  return {
    left: minX,
    top: minY,
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="overflow:visible;display:block;pointer-events:none" aria-hidden="true">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<path d="${d}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${mStart}${mEnd} /></svg>`,
  };
}

const EMBED_POLICY =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:;\">";

function buildEmbedSrcdoc(rawDoc: string): string {
  const body = /<head\b/i.test(rawDoc) ? '' : '<body style="margin:0;background:transparent">';

  return `<!doctype html>${EMBED_POLICY}${body}${rawDoc}`;
}

const hydrated = new WeakSet<Element>();

/**
 * Hydrates `<x-shape>`, `<x-icon>`, `<x-connector>`, and `<x-embed>` inside a rendered slide DOM
 * element so custom slide primitives render crisply without needing custom Web Component globals.
 */
export function hydrateSlideCustomElements(container: HTMLElement, scopeId: string): void {
  const section = container.querySelector('section');

  if (!section || hydrated.has(section)) return;

  hydrated.add(section);

  const shapes = container.querySelectorAll('x-shape');

  shapes.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const rawKind = (htmlEl.getAttribute('kind') ?? 'rect').toLowerCase();
    const kind: SlideShapeKind = ALLOWED_SHAPE_SET.has(rawKind)
      ? (rawKind as SlideShapeKind)
      : 'rect';

    const computed = window.getComputedStyle(htmlEl);
    const fill = computed.backgroundColor;
    const stroke = computed.borderTopColor;
    const strokeWidth = parseNum(htmlEl.style.borderWidth || computed.borderTopWidth);

    htmlEl.style.setProperty('--shape-fill', fill === 'rgba(0, 0, 0, 0)' ? 'currentColor' : fill);
    htmlEl.style.setProperty('--shape-stroke', strokeWidth > 0 ? stroke : 'none');
    htmlEl.style.setProperty('--shape-stroke-w', `${strokeWidth}px`);
    htmlEl.style.background = 'transparent';
    htmlEl.style.border = 'none';
    htmlEl.style.display = htmlEl.style.display || 'block';
    htmlEl.innerHTML = renderShapeSvg(kind);
  });

  const icons = container.querySelectorAll('x-icon');

  icons.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const name = htmlEl.getAttribute('name') ?? 'Star';

    htmlEl.style.display = htmlEl.style.display || 'inline-flex';
    htmlEl.style.alignItems = 'center';
    htmlEl.style.justifyContent = 'center';
    htmlEl.innerHTML = slideIconSvgMarkup(name);
  });

  const connectors = container.querySelectorAll('x-connector');

  connectors.forEach((el, index) => {
    const htmlEl = el as HTMLElement;
    const hasCoords =
      htmlEl.hasAttribute('x1') &&
      htmlEl.hasAttribute('y1') &&
      htmlEl.hasAttribute('x2') &&
      htmlEl.hasAttribute('y2');

    const computed = window.getComputedStyle(htmlEl);
    const strokeWidth = parseNum(htmlEl.style.borderWidth || computed.borderTopWidth) || 3;
    const dashed = (htmlEl.style.borderStyle || computed.borderTopStyle) === 'dashed';

    if (hasCoords) {
      const rendered = renderConnectorSvg({
        x1: parseNum(htmlEl.getAttribute('x1')),
        y1: parseNum(htmlEl.getAttribute('y1')),
        x2: parseNum(htmlEl.getAttribute('x2')),
        y2: parseNum(htmlEl.getAttribute('y2')),
        route: htmlEl.getAttribute('route') ?? 'straight',
        head: htmlEl.getAttribute('head') ?? 'end',
        headStart: htmlEl.getAttribute('head-start') ?? undefined,
        headEnd: htmlEl.getAttribute('head-end') ?? undefined,
        strokeWidth,
        dashed,
        markerId: `fb-conn-${scopeId}-${index}`,
      });

      htmlEl.style.position = 'absolute';
      htmlEl.style.left = `${rendered.left}px`;
      htmlEl.style.top = `${rendered.top}px`;
      htmlEl.style.width = `${rendered.width}px`;
      htmlEl.style.height = `${rendered.height}px`;
      htmlEl.style.border = 'none';
      htmlEl.style.display = 'block';
      htmlEl.innerHTML = rendered.svg;
    } else {
      const w = parseNum(htmlEl.style.width, 96);
      const h = parseNum(htmlEl.style.height, 24);
      const rendered = renderConnectorSvg({
        x1: 0,
        y1: h / 2,
        x2: w,
        y2: h / 2,
        route: 'straight',
        head: htmlEl.getAttribute('head') ?? 'end',
        headStart: htmlEl.getAttribute('head-start') ?? undefined,
        headEnd: htmlEl.getAttribute('head-end') ?? undefined,
        strokeWidth,
        dashed,
        markerId: `fb-conn-flow-${scopeId}-${index}`,
      });

      htmlEl.style.display = 'inline-block';
      htmlEl.style.border = 'none';
      htmlEl.innerHTML = rendered.svg;
    }
  });

  const embeds = container.querySelectorAll('x-embed');

  embeds.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const rawDoc = htmlEl.getAttribute('data-embed-srcdoc') ?? '';
    const srcdoc = buildEmbedSrcdoc(rawDoc);

    htmlEl.style.display = 'block';
    htmlEl.style.overflow = 'hidden';
    htmlEl.innerHTML = '';

    const iframe = container.ownerDocument.createElement('iframe');

    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.setAttribute('title', 'Slide embed');
    iframe.srcdoc = srcdoc;
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';
    htmlEl.appendChild(iframe);
  });
}
