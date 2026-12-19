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
  strokeWidth?: number;
  dashed?: boolean;
  markerId: string;
}): { svg: string; left: number; top: number; width: number; height: number } {
  const pad = Math.max(16, (attrs.strokeWidth ?? 3) * 4);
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
  const sw = Math.min(32, Math.max(1, attrs.strokeWidth ?? 3));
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

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = re.exec(attrs);

  return match?.[1] ?? match?.[2];
}

function buildEmbedSrcdoc(rawDoc: string): string {
  const csp =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:;\">";

  if (/<head\b/i.test(rawDoc)) {
    return rawDoc.replace(/<head\b[^>]*>/i, (m) => `${m}${csp}`);
  }

  return `<!doctype html><html><head>${csp}</head><body style="margin:0;background:transparent">${rawDoc}</body></html>`;
}

/**
 * Hydrates `<x-shape>`, `<x-icon>`, `<x-connector>`, and `<x-embed>` in a sanitized HTML string
 * so server-side exports (HTML, PDF, PNG) and string renders work identically without a live DOM.
 */
export function hydrateSlideHtmlString(sanitizedHtml: string, scopeId = 'slide'): string {
  let connectorIdx = 0;

  let out = sanitizedHtml.replace(
    /<x-shape\b([^>]*)>[\s\S]*?<\/x-shape>/gi,
    (_full, attrs: string) => {
      const rawKind = (readAttr(attrs, 'kind') ?? 'rect').toLowerCase();
      const kind: SlideShapeKind = ALLOWED_SHAPE_SET.has(rawKind)
        ? (rawKind as SlideShapeKind)
        : 'rect';

      const rawStyle = readAttr(attrs, 'style') ?? '';
      const bgMatch = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(rawStyle);
      const fill = bgMatch?.[1]?.trim() || 'currentColor';
      const strippedStyle = rawStyle
        .replace(/(?:^|;)\s*background(?:-color)?\s*:[^;]+/gi, '')
        .trim();

      const mergedStyle = `${strippedStyle ? `${strippedStyle}; ` : ''}display:block; --shape-fill:${fill}`;
      const attrsWithoutStyle = attrs.replace(/\s*\bstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');

      return `<x-shape${attrsWithoutStyle} style="${escapeAttr(mergedStyle)}">${renderShapeSvg(kind)}</x-shape>`;
    },
  );

  out = out.replace(/<x-icon\b([^>]*)>[\s\S]*?<\/x-icon>/gi, (_full, attrs: string) => {
    const name = readAttr(attrs, 'name') ?? 'Star';

    return `<x-icon${attrs}>${slideIconSvgMarkup(name)}</x-icon>`;
  });

  out = out.replace(/<x-connector\b([^>]*)>[\s\S]*?<\/x-connector>/gi, (_full, attrs: string) => {
    const idx = connectorIdx;

    connectorIdx += 1;

    const x1Str = readAttr(attrs, 'x1');
    const y1Str = readAttr(attrs, 'y1');
    const x2Str = readAttr(attrs, 'x2');
    const y2Str = readAttr(attrs, 'y2');
    const rawStyle = readAttr(attrs, 'style') ?? '';
    const swMatch = /border-width\s*:\s*([0-9.]+)/i.exec(rawStyle);
    const strokeWidth = swMatch ? Number.parseFloat(swMatch[1]) : 3;
    const dashed = /border-style\s*:\s*dashed/i.test(rawStyle);

    if (x1Str !== undefined && y1Str !== undefined && x2Str !== undefined && y2Str !== undefined) {
      const rendered = renderConnectorSvg({
        x1: parseNum(x1Str),
        y1: parseNum(y1Str),
        x2: parseNum(x2Str),
        y2: parseNum(y2Str),
        route: readAttr(attrs, 'route') ?? 'straight',
        head: readAttr(attrs, 'head') ?? 'end',
        headStart: readAttr(attrs, 'head-start'),
        headEnd: readAttr(attrs, 'head-end'),
        strokeWidth,
        dashed,
        markerId: `fb-conn-${scopeId}-${idx}`,
      });

      const attrsWithoutStyle = attrs.replace(/\s*\bstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
      const style = `${rawStyle ? `${rawStyle}; ` : ''}position:absolute; left:${rendered.left}px; top:${rendered.top}px; width:${rendered.width}px; height:${rendered.height}px; border:none; display:block`;

      return `<x-connector${attrsWithoutStyle} style="${escapeAttr(style)}">${rendered.svg}</x-connector>`;
    }

    const rendered = renderConnectorSvg({
      x1: 0,
      y1: 12,
      x2: 96,
      y2: 12,
      route: 'straight',
      head: readAttr(attrs, 'head') ?? 'end',
      headStart: readAttr(attrs, 'head-start'),
      headEnd: readAttr(attrs, 'head-end'),
      strokeWidth,
      dashed,
      markerId: `fb-conn-flow-${scopeId}-${idx}`,
    });

    return `<x-connector${attrs}>${rendered.svg}</x-connector>`;
  });

  out = out.replace(/<x-embed\b([^>]*)>[\s\S]*?<\/x-embed>/gi, (_full, attrs: string) => {
    const rawDoc = (readAttr(attrs, 'data-embed-srcdoc') ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');

    const srcdoc = buildEmbedSrcdoc(rawDoc);

    return `<x-embed${attrs}><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="Slide embed" srcdoc="${escapeAttr(srcdoc)}" style="width:100%;height:100%;border:0;pointer-events:none"></iframe></x-embed>`;
  });

  return out;
}

/**
 * Hydrates `<x-shape>`, `<x-icon>`, `<x-connector>`, and `<x-embed>` inside a rendered slide DOM
 * element so custom slide primitives render crisply without needing custom Web Component globals.
 */
export function hydrateSlideCustomElements(container: HTMLElement, scopeId: string): void {
  const shapes = container.querySelectorAll('x-shape');

  shapes.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const rawKind = (htmlEl.getAttribute('kind') ?? 'rect').toLowerCase();
    const kind: SlideShapeKind = ALLOWED_SHAPE_SET.has(rawKind)
      ? (rawKind as SlideShapeKind)
      : 'rect';

    const computed = typeof window !== 'undefined' ? window.getComputedStyle(htmlEl) : undefined;
    const bg =
      htmlEl.style.background ||
      htmlEl.style.backgroundColor ||
      computed?.backgroundColor ||
      '#6366f1';

    const borderColor = htmlEl.style.borderColor || computed?.borderTopColor || 'none';
    const borderWidth = parseNum(htmlEl.style.borderWidth || computed?.borderTopWidth || '0', 0);

    htmlEl.style.setProperty('--shape-fill', bg === 'rgba(0, 0, 0, 0)' ? 'currentColor' : bg);
    htmlEl.style.setProperty('--shape-stroke', borderWidth > 0 ? borderColor : 'none');
    htmlEl.style.setProperty('--shape-stroke-w', `${borderWidth}px`);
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

    const computed = typeof window !== 'undefined' ? window.getComputedStyle(htmlEl) : undefined;
    const strokeWidth = parseNum(htmlEl.style.borderWidth || computed?.borderTopWidth || '3', 3);
    const dashed = (htmlEl.style.borderStyle || computed?.borderTopStyle) === 'dashed';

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
