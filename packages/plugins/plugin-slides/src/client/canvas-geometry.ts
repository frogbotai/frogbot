import type { ElementPath } from '../html-patch.js';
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
  fit?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotate: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  fontStyle: string;
  textDecoration: string;
  textAlign: string;
  lineHeight: string;
  letterSpacing: string;
  color: string;
  backgroundColor: string;
  sectionBackgroundColor: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  opacity: number;
  padding: number;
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

export const SAFE_MARGIN = 128;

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
  const { rot } = parseTranslate(el.style.transform || '');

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
    fit: el.getAttribute('data-fit') ?? 'none',
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.w),
    height: Math.round(box.h),
    rotate: Math.round(rot),
    fontFamily:
      cs.fontFamily
        .split(',')[0]
        ?.replace(/^["']|["']$/g, '')
        .trim() || 'Inter',
    fontSize: Math.round(Number.parseFloat(cs.fontSize) || 32),
    fontWeight: cs.fontWeight || '400',
    fontStyle: cs.fontStyle || 'normal',
    textDecoration: cs.textDecorationLine || 'none',
    textAlign: cs.textAlign || 'left',
    lineHeight: cs.lineHeight || '1.4',
    letterSpacing: cs.letterSpacing || 'normal',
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
    padding: Math.round(Number.parseFloat(cs.paddingTop) || 0),
  };
}

export type SnapTarget = { value: number; rank: number; label?: string };

export function collectSnapTargets(
  section: HTMLElement,
  dragged: HTMLElement,
  width: number,
  height: number,
  scale: number,
): { vTargets: SnapTarget[]; hTargets: SnapTarget[] } {
  const vTargets: SnapTarget[] = [
    { value: width / 2, rank: 3, label: 'center' },
    { value: SAFE_MARGIN, rank: 2, label: 'margin 128' },
    { value: width - SAFE_MARGIN, rank: 2, label: 'margin 128' },
    { value: 0, rank: 1 },
    { value: width, rank: 1 },
  ];

  const hTargets: SnapTarget[] = [
    { value: height / 2, rank: 3, label: 'center' },
    { value: SAFE_MARGIN, rank: 2, label: 'margin 128' },
    { value: height - SAFE_MARGIN, rank: 2, label: 'margin 128' },
    { value: 0, rank: 1 },
    { value: height, rank: 1 },
  ];

  Array.from(section.children).forEach((sib) => {
    if (sib === dragged || sib.tagName.toLowerCase() === 'aside') return;

    const sr = rectInCanvas(sib, section, scale);

    vTargets.push(
      { value: sr.x, rank: 1 },
      { value: sr.x + sr.w / 2, rank: 2 },
      { value: sr.x + sr.w, rank: 1 },
    );

    hTargets.push(
      { value: sr.y, rank: 1 },
      { value: sr.y + sr.h / 2, rank: 2 },
      { value: sr.y + sr.h, rank: 1 },
    );
  });

  return { vTargets, hTargets };
}

export function applySnapping(
  initialRect: CanvasRect,
  dx: number,
  dy: number,
  targets: { vTargets: SnapTarget[]; hTargets: SnapTarget[] },
  tolerance: number,
): { dx: number; dy: number; guides: SnapGuide[] } {
  let snappedDx = dx;
  let snappedDy = dy;
  const guides: SnapGuide[] = [];
  const candX = initialRect.x + dx;
  const candY = initialRect.y + dy;
  const xEdges = [candX, candX + initialRect.w / 2, candX + initialRect.w];
  const yEdges = [candY, candY + initialRect.h / 2, candY + initialRect.h];

  let bestX: { diff: number; pos: number; rank: number; label?: string } | null = null;

  for (const edge of xEdges) {
    for (const target of targets.vTargets) {
      const diff = target.value - edge;

      if (Math.abs(diff) <= tolerance) {
        if (!bestX || target.rank > bestX.rank || Math.abs(diff) < Math.abs(bestX.diff)) {
          bestX = { diff, pos: target.value, rank: target.rank, label: target.label };
        }
      }
    }
  }

  if (bestX) {
    snappedDx += bestX.diff;
    guides.push({ orientation: 'v', position: bestX.pos, label: bestX.label });
  }

  let bestY: { diff: number; pos: number; rank: number; label?: string } | null = null;

  for (const edge of yEdges) {
    for (const target of targets.hTargets) {
      const diff = target.value - edge;

      if (Math.abs(diff) <= tolerance) {
        if (!bestY || target.rank > bestY.rank || Math.abs(diff) < Math.abs(bestY.diff)) {
          bestY = { diff, pos: target.value, rank: target.rank, label: target.label };
        }
      }
    }
  }

  if (bestY) {
    snappedDy += bestY.diff;
    guides.push({ orientation: 'h', position: bestY.pos, label: bestY.label });
  }

  return { dx: snappedDx, dy: snappedDy, guides };
}
