'use client';

import { type RefObject, useEffect } from 'react';

import {
  type ElementPath,
  type InsertElementSpec,
  patchElementStyles,
  reorderElementZOrder,
} from '../html-patch.js';
import type { SlideRecord } from '../schema.js';
import type { SelectedElementInfo } from './canvas-geometry.js';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName.toLowerCase();

  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable ||
    Boolean(target.closest('[contenteditable="true"]'))
  );
}

export type UseSlideShortcutsOptions = {
  rootRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  readOnly: boolean;
  viewMode: 'slide' | 'grid' | 'source';
  activeIndex: number;
  slideCount: number;
  currentSlide: SlideRecord | undefined;
  selectedPath: ElementPath | null;
  selectedInfo: SelectedElementInfo | null;
  onStartPresenting: (fromBeginning: boolean) => void;
  onAsk?: () => void;
  onOpenFind: () => void;
  onTogglePanels: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDuplicateElement: () => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteElement: () => void;
  onClearSelection: () => void;
  onZoomChange: (step: -1 | 0 | 1) => void;
  onNavigateSlide: (updater: (idx: number) => number) => void;
  onInsertElement: (spec: InsertElementSpec) => void;
  onUpdateSlideHtml: (nextHtml: string) => void;
  onSelectPath: (path: ElementPath | null) => void;
};

/** Keyboard shortcuts matching Claude Desktop Slides (present, undo/redo, zoom, z-order, nudge, quick insert). */
export function useSlideShortcuts({
  rootRef,
  disabled,
  readOnly,
  viewMode,
  activeIndex,
  slideCount,
  currentSlide,
  selectedPath,
  selectedInfo,
  onStartPresenting,
  onAsk,
  onOpenFind,
  onTogglePanels,
  onUndo,
  onRedo,
  onDuplicateElement,
  onDuplicateSlide,
  onDeleteElement,
  onClearSelection,
  onZoomChange,
  onNavigateSlide,
  onInsertElement,
  onUpdateSlideHtml,
  onSelectPath,
}: UseSlideShortcutsOptions): void {
  useEffect(() => {
    if (disabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const root = rootRef.current;

      if (!root) return;

      const inPanel =
        document.activeElement &&
        (root.contains(document.activeElement) || document.activeElement === document.body);

      if (!inPanel) return;

      const meta = event.metaKey || event.ctrlKey;

      if (onAsk && meta && event.key === "'" && !event.altKey && !event.isComposing) {
        event.preventDefault();
        onAsk();

        return;
      }

      if ((meta && event.key === 'Enter') || event.key === 'F5') {
        event.preventDefault();
        onStartPresenting(event.shiftKey);

        return;
      }

      if (meta && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        onOpenFind();

        return;
      }

      if (meta && event.key === '\\') {
        event.preventDefault();
        onTogglePanels();

        return;
      }

      if (isTypingTarget(event.target)) return;

      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();

        if (event.shiftKey) onRedo();
        else onUndo();

        return;
      }

      if (meta && event.key.toLowerCase() === 'd') {
        event.preventDefault();

        if (selectedPath) onDuplicateElement();
        else if (currentSlide) onDuplicateSlide(activeIndex);

        return;
      }

      if ((meta && event.key === '0') || (event.shiftKey && event.key === '!')) {
        event.preventDefault();
        onZoomChange(0);

        return;
      }

      if (meta && (event.key === '=' || event.key === '+')) {
        event.preventDefault();
        onZoomChange(1);

        return;
      }

      if (meta && event.key === '-') {
        event.preventDefault();
        onZoomChange(-1);

        return;
      }

      if (
        meta &&
        selectedPath &&
        currentSlide &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
      ) {
        event.preventDefault();

        const dir =
          event.key === 'ArrowUp'
            ? event.shiftKey
              ? 'front'
              : 'forward'
            : event.shiftKey
              ? 'back'
              : 'backward';

        const { html, newPath } = reorderElementZOrder(currentSlide.html, selectedPath, dir);

        onUpdateSlideHtml(html);
        onSelectPath(newPath);

        return;
      }

      if (selectedPath && currentSlide) {
        if (event.key === 'Backspace' || event.key === 'Delete') {
          event.preventDefault();
          onDeleteElement();

          return;
        }

        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();

          const step = event.shiftKey ? 10 : 1;
          const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
          const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
          const nextX = (selectedInfo?.x ?? 0) + dx;
          const nextY = (selectedInfo?.y ?? 0) + dy;

          onUpdateSlideHtml(
            patchElementStyles(currentSlide.html, selectedPath, {
              position: 'absolute',
              left: `${nextX}px`,
              top: `${nextY}px`,
            }),
          );

          return;
        }

        if (event.key === 'Escape') {
          event.preventDefault();
          onClearSelection();

          return;
        }
      }

      if (!selectedPath && slideCount > 0) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          event.preventDefault();
          onNavigateSlide((i) => Math.min(slideCount - 1, i + 1));

          return;
        }

        if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          event.preventDefault();
          onNavigateSlide((i) => Math.max(0, i - 1));

          return;
        }

        if (/^[1-9]$/.test(event.key) && !meta && !event.altKey) {
          const target = Number.parseInt(event.key, 10) - 1;

          if (target < slideCount) onNavigateSlide(() => target);

          return;
        }
      }

      if (!meta && !event.altKey && !readOnly && currentSlide && viewMode === 'slide') {
        const lower = event.key.toLowerCase();

        if (lower === 't' && !event.shiftKey) {
          event.preventDefault();
          onInsertElement({ kind: 'text' });
        } else if (lower === 't' && event.shiftKey) {
          event.preventDefault();
          onInsertElement({ kind: 'table' });
        } else if (lower === 'r') {
          event.preventDefault();
          onInsertElement({ kind: 'shape', shape: event.shiftKey ? 'rounded' : 'rect' });
        } else if (lower === 'o') {
          event.preventDefault();
          onInsertElement({ kind: 'shape', shape: 'ellipse' });
        } else if (lower === 'd') {
          event.preventDefault();
          onInsertElement({ kind: 'shape', shape: 'diamond' });
        } else if (lower === 'l') {
          event.preventDefault();
          onInsertElement({ kind: 'shape', shape: event.shiftKey ? 'arrow-right' : 'line' });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeIndex,
    currentSlide,
    disabled,
    onClearSelection,
    onDeleteElement,
    onDuplicateElement,
    onDuplicateSlide,
    onInsertElement,
    onNavigateSlide,
    onAsk,
    onOpenFind,
    onRedo,
    onSelectPath,
    onStartPresenting,
    onTogglePanels,
    onUndo,
    onUpdateSlideHtml,
    onZoomChange,
    readOnly,
    rootRef,
    selectedInfo?.x,
    selectedInfo?.y,
    selectedPath,
    slideCount,
    viewMode,
  ]);
}
