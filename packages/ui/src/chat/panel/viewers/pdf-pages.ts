import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

export const MAX_CANVAS_PIXELS = 1 << 24;
export const MAX_CANVAS_SIDE = 32_767;

/** How far outside the view a page starts loading and drawing. */
export const PDF_NEAR_MARGIN = '400px 0px';

/** The most pages that keep a drawn canvas; past it, the one farthest from the view is freed. */
export const PDF_DRAWN_PAGES = 6;

/** The zoom steps, as a share of the panel's width: 1 fits a page to it. */
export const PDF_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4] as const;

export const MIN_ZOOM = PDF_ZOOM_STEPS[0];
export const MAX_ZOOM = PDF_ZOOM_STEPS[PDF_ZOOM_STEPS.length - 1];

/** A page is drawn again only when its width crosses a step this wide, not on every pixel of a drag. */
export const DRAW_STEP = 16;

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export type Size = { height: number; width: number };

export type PdfLink = {
  box: { height: number; left: number; top: number; width: number };
  dest?: unknown;
  href?: string;
};

export type Watch = (element: Element, onNear: (near: boolean) => void) => () => void;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The next zoom step in or out from `zoom`. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  if (direction > 0) return PDF_ZOOM_STEPS.find((step) => step > zoom + 0.001) ?? MAX_ZOOM;

  return [...PDF_ZOOM_STEPS].reverse().find((step) => step < zoom - 0.001) ?? MIN_ZOOM;
}

/**
 * Which pages keep a drawn canvas. A page holds its canvas once drawn; when more than `limit`
 * pages hold one, those outside the view's margin that are farthest from the pages in it (or from
 * `current`, when none are) let theirs go.
 */
export class DrawnPages {
  current = 1;

  private readonly pages = new Map<number, { near: boolean; release: () => void }>();

  constructor(readonly limit: number) {}

  hold(page: number, near: boolean, release: () => void) {
    this.pages.set(page, { near, release });
    this.trim();
  }

  setNear(page: number, near: boolean) {
    const held = this.pages.get(page);

    if (!held) return;

    held.near = near;
    this.trim();
  }

  drop(page: number) {
    this.pages.delete(page);
  }

  get size() {
    return this.pages.size;
  }

  trim() {
    while (this.pages.size > this.limit) {
      const near = [...this.pages].filter(([, held]) => held.near).map(([page]) => page);
      const anchors = near.length > 0 ? near : [this.current];
      let farthest: number | undefined;
      let distance = -1;

      for (const [page, held] of this.pages) {
        if (held.near) continue;

        const away = Math.min(...anchors.map((anchor) => Math.abs(page - anchor)));

        if (away > distance) {
          farthest = page;
          distance = away;
        }
      }

      if (farthest === undefined) return;

      const held = this.pages.get(farthest)!;

      this.pages.delete(farthest);
      held.release();
    }
  }
}

/** `url` when it opens a web page or an email, the only links a PDF may open from the panel. */
export function safeLinkHref(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;

  try {
    const parsed = new URL(url);

    return LINK_PROTOCOLS.has(parsed.protocol) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** The page's link annotations, placed as shares of the page's box. */
export async function pageLinks(page: PDFPageProxy): Promise<PdfLink[]> {
  const annotations: unknown[] = await page.getAnnotations({ intent: 'display' });
  const view = page.getViewport({ scale: 1 });
  const links: PdfLink[] = [];

  for (const annotation of annotations) {
    const { dest, rect, subtype, url } = (annotation ?? {}) as {
      dest?: unknown;
      rect?: number[];
      subtype?: string;
      url?: unknown;
    };

    if (subtype !== 'Link' || !Array.isArray(rect) || rect.length !== 4) continue;

    const href = safeLinkHref(url);

    if (!href && (dest === undefined || dest === null)) continue;

    const [x1, y1] = view.convertToViewportPoint(rect[0], rect[1]) as number[];
    const [x2, y2] = view.convertToViewportPoint(rect[2], rect[3]) as number[];

    links.push({
      box: {
        height: (Math.abs(y2 - y1) / view.height) * 100,
        left: (Math.min(x1, x2) / view.width) * 100,
        top: (Math.min(y1, y2) / view.height) * 100,
        width: (Math.abs(x2 - x1) / view.width) * 100,
      },
      dest: href ? undefined : dest,
      href,
    });
  }

  return links;
}

/** The page number a link's destination points at, if the document can say. */
export async function destinationPage(pdf: PDFDocumentProxy, dest: unknown) {
  try {
    const explicit: unknown = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;

    if (!Array.isArray(explicit)) return undefined;

    const target: unknown = explicit[0];
    const index =
      typeof target === 'number'
        ? target
        : target && typeof target === 'object'
          ? await pdf.getPageIndex(target as Parameters<PDFDocumentProxy['getPageIndex']>[0])
          : undefined;

    return index === undefined ? undefined : index + 1;
  } catch {
    return undefined;
  }
}

export function freeCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

export function padding(element: HTMLElement, sides: 'block' | 'inline') {
  const style = getComputedStyle(element);
  const [start, end] =
    sides === 'inline'
      ? [style.paddingLeft, style.paddingRight]
      : [style.paddingTop, style.paddingBottom];

  return (Number.parseFloat(start) || 0) + (Number.parseFloat(end) || 0);
}

/** The page whose box crosses a third of the way down the view. */
export function pageAt(root: HTMLElement): number {
  const pages = root.querySelectorAll<HTMLElement>(':scope > [data-page]');
  const line = root.scrollTop + root.clientHeight / 3;
  let low = 0;
  let high = pages.length - 1;

  while (low < high) {
    const middle = (low + high) >> 1;
    const page = pages[middle];

    if (page.offsetTop + page.offsetHeight > line) high = middle;
    else low = middle + 1;
  }

  return Math.max(1, low + 1);
}
