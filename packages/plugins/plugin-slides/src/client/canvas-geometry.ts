import type { ElementPath } from '../html-patch.js';
import type { slideDimensions } from '../schema.js';
import { parseCssColorToHex } from '../themes.js';

export type SelectedElementInfo = {
  path: ElementPath;
  tag: string;
  text: string;
  locked: boolean;
  isText: boolean;
  isTable: boolean;
  isImage: boolean;
  isShape: boolean;
  isIcon: boolean;
  isConnector: boolean;
  shapeKind?: string;
  iconName?: string;
  connectorRoute?: string;
  connectorHead?: string;
  alt?: string;
  x: number;
  y: number;
  width: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  fontStyle: string;
  textAlign: string;
  color: string;
  backgroundColor: string;
  sectionBackgroundColor: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  opacity: number;
};

export type SnapGuide = {
  orientation: 'v' | 'h';
  position: number;
  label?: string;
};

export type CanvasRect = { x: number; y: number; w: number; h: number };

const TEXT_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'li',
  'blockquote',
  'td',
  'th',
  'span',
]);

/** Generated slides often put captions and numbers directly in a div. */
export function isTextElement(el: HTMLElement): boolean {
  if (TEXT_TAGS.has(el.localName) || el.hasAttribute('data-text')) return true;

  return (
    el.localName === 'div' &&
    !el.hasAttribute('data-group') &&
    Boolean(el.textContent?.trim()) &&
    !el.querySelector(':not(b,strong,em,i,br,span,u,s,small,mark,sub,sup,a)')
  );
}

/** Name the selection in the editor without exposing markup to the person editing. */
export function selectionName(info: SelectedElementInfo): string {
  if (/^h[1-6]$/.test(info.tag)) return 'heading';
  if (info.isImage) return 'image';
  if (info.isTable) return 'table';
  if (info.isShape) return 'shape';
  if (info.isIcon) return 'icon';
  if (info.isConnector) return 'connector';

  return info.isText ? 'text' : 'selection';
}

export function parseTranslate(transform: string): { tx: number; ty: number; rot: number } {
  let tx = 0;
  let ty = 0;
  let rot = 0;
  const tMatch = /translate\(\s*([+-]?\d*\.?\d+)px(?:,\s*([+-]?\d*\.?\d+)px)?\s*\)/i.exec(
    transform,
  );

  if (tMatch) {
    tx = Number.parseFloat(tMatch[1]) || 0;
    ty = Number.parseFloat(tMatch[2] ?? '0') || 0;
  }

  const rMatch = /rotate\(\s*([+-]?\d*\.?\d+)deg\s*\)/i.exec(transform);

  if (rMatch) {
    rot = Number.parseFloat(rMatch[1]) || 0;
  }

  return { tx, ty, rot };
}

export function formatTransform(tx: number, ty: number, rot: number): string | null {
  const parts: string[] = [];

  if (Math.abs(tx) >= 0.5 || Math.abs(ty) >= 0.5) {
    parts.push(`translate(${Math.round(tx)}px, ${Math.round(ty)}px)`);
  }

  if (Math.abs(rot) >= 0.5) {
    parts.push(`rotate(${Math.round(rot)}deg)`);
  }

  return parts.length > 0 ? parts.join(' ') : null;
}

function solidColor(value: string): string | null {
  if (!value || value === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(value)) return null;

  return parseCssColorToHex(value);
}

function isSelectableElement(el: HTMLElement, section: HTMLElement): boolean {
  if (el === section) return false;

  const tag = el.tagName.toLowerCase();

  if (tag === 'aside' || tag === 'style' || tag === 'script') return false;

  if (tag === 'div') {
    const cs = window.getComputedStyle(el);
    const hasBg =
      Boolean(solidColor(cs.backgroundColor)) ||
      (cs.backgroundImage && cs.backgroundImage !== 'none');

    const hasBorder = Number.parseFloat(cs.borderTopWidth) > 0;
    const isGroup = el.hasAttribute('data-group');
    const isEmpty = el.children.length === 0;

    return hasBg || hasBorder || isGroup || isEmpty || isTextElement(el);
  }

  return true;
}

export function findSelectableTarget(
  rawTarget: EventTarget | null,
  section: HTMLElement,
): HTMLElement | null {
  let cur = rawTarget instanceof Element ? rawTarget : null;

  while (cur && cur !== section) {
    if (cur instanceof HTMLElement) {
      const tag = cur.tagName.toLowerCase();

      if (tag === 'svg' || cur.closest('x-icon, x-connector, x-shape')) {
        const custom = cur.closest('x-icon, x-connector, x-shape') as HTMLElement | null;

        return custom ?? cur;
      }

      if (
        cur.parentElement !== section &&
        cur.matches('b,strong,em,i,br,u,s,small,mark,sub,sup,a')
      ) {
        cur = cur.parentElement;
        continue;
      }

      if (tag === 'tr' || tag === 'tbody' || tag === 'thead') {
        const table = cur.closest('table') as HTMLElement | null;

        if (table) return table;
      }

      if (isSelectableElement(cur, section)) return cur;
    }

    cur = cur.parentElement;
  }

  return null;
}

export function rectInCanvas(el: Element, section: Element, scale: number): CanvasRect {
  const sec = section.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const safeScale = scale > 0.001 ? scale : 1;

  return {
    x: (r.left - sec.left) / safeScale,
    y: (r.top - sec.top) / safeScale,
    w: r.width / safeScale,
    h: r.height / safeScale,
  };
}

export function measureSelectedElement(
  el: HTMLElement,
  section: HTMLElement,
  path: ElementPath,
  scale: number,
): SelectedElementInfo {
  const cs = window.getComputedStyle(el);
  const secCs = window.getComputedStyle(section);
  const box = rectInCanvas(el, section, scale);
  const tag = el.tagName.toLowerCase();

  return {
    path,
    tag,
    text: (el.textContent ?? '').trim().slice(0, 140),
    locked: Boolean(el.closest('[data-locked]')),
    isText: isTextElement(el),
    isTable: tag === 'table',
    isImage: tag === 'img',
    isShape: tag === 'x-shape',
    isIcon: tag === 'x-icon',
    isConnector: tag === 'x-connector',
    shapeKind: el.getAttribute('kind') ?? undefined,
    iconName: el.getAttribute('name') ?? undefined,
    connectorRoute: el.getAttribute('route') ?? undefined,
    connectorHead: el.getAttribute('head') ?? undefined,
    alt: el.getAttribute('alt') ?? undefined,
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.w),
    fontFamily:
      cs.fontFamily
        .split(',')[0]
        ?.replace(/^["']|["']$/g, '')
        .trim() || 'Inter',
    fontSize: Math.round(Number.parseFloat(cs.fontSize) || 32),
    fontWeight: cs.fontWeight || '400',
    fontStyle: cs.fontStyle || 'normal',
    textAlign: cs.textAlign || 'left',
    color: parseCssColorToHex(cs.color) ?? '#141821',
    backgroundColor: solidColor(cs.backgroundColor) ?? 'transparent',
    sectionBackgroundColor:
      solidColor(cs.backgroundColor) ??
      solidColor(secCs.backgroundImage?.match(/rgba?\([^)]+\)/i)?.[0] ?? '') ??
      solidColor(secCs.backgroundColor) ??
      '#f8f7f4',
    borderColor: parseCssColorToHex(cs.borderTopColor) ?? '#e2e5ec',
    borderWidth: Math.round(Number.parseFloat(cs.borderTopWidth) || 0),
    borderRadius: Math.round(Number.parseFloat(cs.borderTopLeftRadius) || 0),
    opacity: Math.round(Number.parseFloat(cs.opacity || '1') * 100),
  };
}

type SnapTarget = { value: number; rank: number; label?: string };

type SnapTargets = { vTargets: SnapTarget[]; hTargets: SnapTarget[] };

function canvasTargets(size: number, margin: number): SnapTarget[] {
  return [
    { value: size / 2, rank: 3, label: 'center' },
    { value: margin, rank: 2, label: `margin ${margin}` },
    { value: size - margin, rank: 2, label: `margin ${margin}` },
    { value: 0, rank: 1 },
    { value: size, rank: 1 },
  ];
}

function edges(start: number, length: number): number[] {
  return [start, start + length / 2, start + length];
}

function siblingTargets(start: number, length: number): SnapTarget[] {
  return edges(start, length).map((value, index) => ({ value, rank: index === 1 ? 2 : 1 }));
}

export function collectSnapTargets(
  section: HTMLElement,
  dragged: HTMLElement,
  canvas: ReturnType<typeof slideDimensions>,
  scale: number,
): SnapTargets {
  const siblings = Array.from(section.children)
    .filter((el) => el !== dragged && el.localName !== 'aside')
    .map((el) => rectInCanvas(el, section, scale));

  return {
    vTargets: [
      ...canvasTargets(canvas.width, canvas.margin),
      ...siblings.flatMap(({ x, w }) => siblingTargets(x, w)),
    ],
    hTargets: [
      ...canvasTargets(canvas.height, canvas.margin),
      ...siblings.flatMap(({ y, h }) => siblingTargets(y, h)),
    ],
  };
}

function bestSnap(
  start: number,
  length: number,
  targets: SnapTarget[],
  tolerance: number,
): (SnapTarget & { diff: number }) | undefined {
  let best: (SnapTarget & { diff: number }) | undefined;

  for (const edge of edges(start, length)) {
    for (const target of targets) {
      const diff = target.value - edge;

      if (Math.abs(diff) > tolerance) continue;

      if (!best || target.rank > best.rank || Math.abs(diff) < Math.abs(best.diff)) {
        best = { ...target, diff };
      }
    }
  }

  return best;
}

export function applySnapping(
  rect: CanvasRect,
  dx: number,
  dy: number,
  { vTargets, hTargets }: SnapTargets,
  tolerance: number,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const x = bestSnap(rect.x + dx, rect.w, vTargets, tolerance);
  const y = bestSnap(rect.y + dy, rect.h, hTargets, tolerance);
  const guides: SnapGuide[] = [];

  if (x) guides.push({ orientation: 'v', position: x.value, label: x.label });
  if (y) guides.push({ orientation: 'h', position: y.value, label: y.label });

  return { dx: dx + (x?.diff ?? 0), dy: dy + (y?.diff ?? 0), guides };
}
