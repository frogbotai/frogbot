import { type ElementPath, patchElementStyles, resolveElementByPath } from '../html-patch.js';
import type { slideDimensions } from '../schema.js';
import {
  applySnapping,
  type CanvasRect,
  collectSnapTargets,
  formatTransform,
  parseTranslate,
  rectInCanvas,
  type SnapGuide,
} from './canvas-geometry.js';

type Styles = Record<string, string | null>;

type MousePoint = Pick<MouseEvent, 'clientX' | 'clientY'>;

export type DragCallbacks = {
  section: HTMLElement;
  slideHtml: string;
  selectedPath: ElementPath;
  scale: number;
  canvas: ReturnType<typeof slideDimensions>;
  onRect: (rect: CanvasRect) => void;
  onGuides: (guides: SnapGuide[]) => void;
  onCommitHtml: (nextHtml: string) => void;
};

function trackMouse(
  start: MousePoint,
  onMove: (event: MouseEvent) => void,
  onUp: () => void,
): void {
  let moved = false;

  const move = (event: MouseEvent) => {
    moved ||= event.clientX !== start.clientX || event.clientY !== start.clientY;

    if (moved) onMove(event);
  };

  const stop = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', stop);
    onUp();
  };

  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', stop);
}

function unlockedElement({
  section,
  selectedPath,
}: Pick<DragCallbacks, 'section' | 'selectedPath'>) {
  const el = resolveElementByPath(section, selectedPath);

  return el?.closest('[data-locked]') ? null : el;
}

export function beginDragMove(start: MousePoint, ctx: DragCallbacks): void {
  const el = unlockedElement(ctx);

  if (!el) return;

  const rect = rectInCanvas(el, ctx.section, ctx.scale);
  const isAbsolute = window.getComputedStyle(el).position === 'absolute';
  const left = Number.parseFloat(el.style.left) || rect.x;
  const top = Number.parseFloat(el.style.top) || rect.y;
  const { tx, ty, rot } = parseTranslate(el.style.transform);
  const targets = collectSnapTargets(ctx.section, el, ctx.canvas, ctx.scale);
  const tolerance = 8 / Math.max(ctx.scale, 0.15);
  let moved = false;
  let styles: Styles = {};

  trackMouse(
    start,
    (event) => {
      const rawDx = (event.clientX - start.clientX) / ctx.scale;
      const rawDy = (event.clientY - start.clientY) / ctx.scale;
      const { dx, dy, guides } = event.altKey
        ? { dx: rawDx, dy: rawDy, guides: [] }
        : applySnapping(rect, rawDx, rawDy, targets, tolerance);

      moved = Math.abs(dx) >= 1 || Math.abs(dy) >= 1;

      styles = isAbsolute
        ? { left: `${Math.round(left + dx)}px`, top: `${Math.round(top + dy)}px` }
        : { transform: formatTransform(tx + dx, ty + dy, rot) };

      Object.assign(el.style, styles);
      ctx.onGuides(guides);
      ctx.onRect(rectInCanvas(el, ctx.section, ctx.scale));
    },
    () => {
      ctx.onGuides([]);

      if (moved) ctx.onCommitHtml(patchElementStyles(ctx.slideHtml, ctx.selectedPath, styles));
    },
  );
}

export function beginResize(
  handle: string,
  start: MousePoint,
  ctx: Omit<DragCallbacks, 'canvas' | 'onGuides'>,
): void {
  const el = unlockedElement(ctx);

  if (!el) return;

  const rect = rectInCanvas(el, ctx.section, ctx.scale);
  const isAbsolute = window.getComputedStyle(el).position === 'absolute';
  const left = Number.parseFloat(el.style.left) || rect.x;
  const top = Number.parseFloat(el.style.top) || rect.y;
  const changesHeight = handle.includes('n') || handle.includes('s');
  let styles: Styles | undefined;

  trackMouse(
    start,
    (event) => {
      const dx = (event.clientX - start.clientX) / ctx.scale;
      const dy = (event.clientY - start.clientY) / ctx.scale;
      let width = rect.w;
      let height = rect.h;

      if (handle.includes('e')) width = Math.max(24, rect.w + dx);
      if (handle.includes('w')) width = Math.max(24, rect.w - dx);
      if (handle.includes('s')) height = Math.max(20, rect.h + dy);
      if (handle.includes('n')) height = Math.max(20, rect.h - dy);

      const nextLeft = handle.includes('w') ? left + rect.w - width : left;
      const nextTop = handle.includes('n') ? top + rect.h - height : top;

      if (event.shiftKey && rect.w > 0 && rect.h > 0) {
        height = Math.max(20, width / (rect.w / rect.h));
      }

      styles = {
        width: `${Math.round(width)}px`,
        ...(changesHeight && { height: `${Math.round(height)}px` }),
        ...(isAbsolute && { left: `${Math.round(nextLeft)}px`, top: `${Math.round(nextTop)}px` }),
      };

      Object.assign(el.style, styles);
      ctx.onRect(rectInCanvas(el, ctx.section, ctx.scale));
    },
    () => {
      if (styles) ctx.onCommitHtml(patchElementStyles(ctx.slideHtml, ctx.selectedPath, styles));
    },
  );
}

export function beginRotate(
  start: MousePoint,
  ctx: Pick<DragCallbacks, 'section' | 'slideHtml' | 'selectedPath' | 'onCommitHtml'>,
): void {
  const el = unlockedElement(ctx);

  if (!el) return;

  const box = el.getBoundingClientRect();
  const centerX = box.left + box.width / 2;
  const centerY = box.top + box.height / 2;
  const { tx, ty } = parseTranslate(el.style.transform);
  let styles: Styles | undefined;

  trackMouse(
    start,
    (event) => {
      const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX);
      const degrees = (angle * 180) / Math.PI + 90;
      const step = event.shiftKey ? 15 : 1;

      styles = { transform: formatTransform(tx, ty, Math.round(degrees / step) * step) };
      Object.assign(el.style, styles);
    },
    () => {
      if (styles) ctx.onCommitHtml(patchElementStyles(ctx.slideHtml, ctx.selectedPath, styles));
    },
  );
}
