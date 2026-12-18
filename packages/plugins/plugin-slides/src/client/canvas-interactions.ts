import { type ElementPath, patchElementStyles, resolveElementByPath } from '../html-patch.js';
import {
  applySnapping,
  type CanvasRect,
  collectSnapTargets,
  formatTransform,
  parseTranslate,
  rectInCanvas,
  type SnapGuide,
} from './canvas-geometry.js';

export type DragCallbacks = {
  section: HTMLElement;
  slideHtml: string;
  selectedPath: ElementPath;
  scale: number;
  width: number;
  height: number;
  onRect: (rect: CanvasRect) => void;
  onGuides: (guides: SnapGuide[]) => void;
  onCommitHtml: (nextHtml: string) => void;
};

/** Starts a snap-guided drag-move gesture for a selected slide element. */
export function beginDragMove(
  startClientX: number,
  startClientY: number,
  ctx: DragCallbacks,
): void {
  const el = resolveElementByPath(ctx.section, ctx.selectedPath);

  if (!el || el.hasAttribute('data-locked')) return;

  const initialRect = rectInCanvas(el, ctx.section, ctx.scale);
  const isAbsolute = window.getComputedStyle(el).position === 'absolute';
  const origLeft = Number.parseFloat(el.style.left || '') || initialRect.x;
  const origTop = Number.parseFloat(el.style.top || '') || initialRect.y;
  const origTransform = parseTranslate(el.style.transform || '');
  const snapTargets = collectSnapTargets(ctx.section, el, ctx.width, ctx.height, ctx.scale);
  const tol = 8 / Math.max(ctx.scale, 0.15);
  let finalDx = 0;
  let finalDy = 0;

  const onMove = (moveEvent: MouseEvent) => {
    const rawDx = (moveEvent.clientX - startClientX) / ctx.scale;
    const rawDy = (moveEvent.clientY - startClientY) / ctx.scale;
    const snapped = moveEvent.altKey
      ? { dx: rawDx, dy: rawDy, guides: [] }
      : applySnapping(initialRect, rawDx, rawDy, snapTargets, tol);

    finalDx = snapped.dx;
    finalDy = snapped.dy;
    ctx.onGuides(snapped.guides);

    if (isAbsolute) {
      el.style.left = `${Math.round(origLeft + finalDx)}px`;
      el.style.top = `${Math.round(origTop + finalDy)}px`;
    } else {
      el.style.transform =
        formatTransform(
          origTransform.tx + finalDx,
          origTransform.ty + finalDy,
          origTransform.rot,
        ) ?? '';
    }

    ctx.onRect(rectInCanvas(el, ctx.section, ctx.scale));
  };

  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    ctx.onGuides([]);

    if (Math.abs(finalDx) < 1 && Math.abs(finalDy) < 1) return;

    const styles: Record<string, string | null> = isAbsolute
      ? {
          left: `${Math.round(origLeft + finalDx)}px`,
          top: `${Math.round(origTop + finalDy)}px`,
        }
      : {
          transform: formatTransform(
            origTransform.tx + finalDx,
            origTransform.ty + finalDy,
            origTransform.rot,
          ),
        };

    ctx.onCommitHtml(patchElementStyles(ctx.slideHtml, ctx.selectedPath, styles));
  };

  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

/** Starts an 8-handle resize gesture for a selected slide element. */
export function beginResize(
  handle: string,
  startClientX: number,
  startClientY: number,
  ctx: Omit<DragCallbacks, 'width' | 'height' | 'onGuides'>,
): void {
  const el = resolveElementByPath(ctx.section, ctx.selectedPath);

  if (!el || el.hasAttribute('data-locked')) return;

  const orig = rectInCanvas(el, ctx.section, ctx.scale);
  const isAbsolute = window.getComputedStyle(el).position === 'absolute';
  const origLeft = Number.parseFloat(el.style.left || '') || orig.x;
  const origTop = Number.parseFloat(el.style.top || '') || orig.y;
  let nextW = orig.w;
  let nextH = orig.h;
  let nextLeft = origLeft;
  let nextTop = origTop;

  const onMove = (moveEvent: MouseEvent) => {
    const dx = (moveEvent.clientX - startClientX) / ctx.scale;
    const dy = (moveEvent.clientY - startClientY) / ctx.scale;

    nextW = orig.w;
    nextH = orig.h;
    nextLeft = origLeft;
    nextTop = origTop;

    if (handle.includes('e')) nextW = Math.max(24, orig.w + dx);

    if (handle.includes('w')) {
      nextW = Math.max(24, orig.w - dx);

      if (isAbsolute) nextLeft = origLeft + (orig.w - nextW);
    }

    if (handle.includes('s')) nextH = Math.max(20, orig.h + dy);

    if (handle.includes('n')) {
      nextH = Math.max(20, orig.h - dy);

      if (isAbsolute) nextTop = origTop + (orig.h - nextH);
    }

    if (moveEvent.shiftKey && orig.w > 0 && orig.h > 0) {
      nextH = Math.max(20, nextW / (orig.w / orig.h));
    }

    el.style.width = `${Math.round(nextW)}px`;

    if (handle.includes('n') || handle.includes('s')) el.style.height = `${Math.round(nextH)}px`;

    if (isAbsolute) {
      el.style.left = `${Math.round(nextLeft)}px`;
      el.style.top = `${Math.round(nextTop)}px`;
    }

    ctx.onRect(rectInCanvas(el, ctx.section, ctx.scale));
  };

  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);

    const styles: Record<string, string | null> = {
      width: `${Math.round(nextW)}px`,
      ...(handle.includes('n') || handle.includes('s') ? { height: `${Math.round(nextH)}px` } : {}),
      ...(isAbsolute ? { left: `${Math.round(nextLeft)}px`, top: `${Math.round(nextTop)}px` } : {}),
    };

    ctx.onCommitHtml(patchElementStyles(ctx.slideHtml, ctx.selectedPath, styles));
  };

  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

/** Starts a rotation gesture around the selected element's center (Shift snaps to 15° steps). */
export function beginRotate(
  ctx: Pick<DragCallbacks, 'section' | 'slideHtml' | 'selectedPath' | 'onCommitHtml'>,
): void {
  const el = resolveElementByPath(ctx.section, ctx.selectedPath);

  if (!el || el.hasAttribute('data-locked')) return;

  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const orig = parseTranslate(el.style.transform || '');
  let nextRot = orig.rot;

  const onMove = (moveEvent: MouseEvent) => {
    const deg = (Math.atan2(moveEvent.clientY - cy, moveEvent.clientX - cx) * 180) / Math.PI + 90;

    nextRot = moveEvent.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
    el.style.transform = formatTransform(orig.tx, orig.ty, nextRot) ?? '';
  };

  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);

    ctx.onCommitHtml(
      patchElementStyles(ctx.slideHtml, ctx.selectedPath, {
        transform: formatTransform(orig.tx, orig.ty, nextRot),
      }),
    );
  };

  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}
