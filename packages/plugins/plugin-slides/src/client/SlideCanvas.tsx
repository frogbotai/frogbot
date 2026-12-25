'use client';

import {
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { scopeDeckCss } from '../css-scope.js';
import { type ElementPath, elementPathFrom, resolveElementByPath } from '../html-patch.js';
import { hydrateSlideCustomElements } from '../hydrate.js';
import { sanitizeSlideHtml } from '../sanitizer.js';
import { slideDimensions, type SlideFace, type SlideRecord, type SlideSize } from '../schema.js';
import {
  type CanvasRect,
  findSelectableTarget,
  measureSelectedElement,
  rectInCanvas,
  type SelectedElementInfo,
  type SnapGuide,
} from './canvas-geometry.js';
import { beginDragMove, beginResize, beginRotate } from './canvas-interactions.js';
import { TextFormatToolbar } from './TextFormatToolbar.js';
import { useDeckFonts } from './useDeckFonts.js';
import { useInlineEdit } from './useInlineEdit.js';

export type SlideCanvasProps = {
  slide: SlideRecord;
  css?: string;
  faces?: Record<string, SlideFace>;
  size?: SlideSize;
  mode: 'thumbnail' | 'edit' | 'present';
  selectedPath?: ElementPath | null;
  onSelectPath?: (path: ElementPath | null, info: SelectedElementInfo | null) => void;
  onChangeHtml?: (nextHtml: string) => void;
  /** In `present` mode, how many `.fragment` steps have been revealed. */
  revealedSteps?: number;
  onStageClick?: () => void;
};

function fragmentOrder(el: HTMLElement): number {
  return Number(el.dataset.fragmentIndex ?? Number.MAX_SAFE_INTEGER);
}

export function SlideCanvas({
  slide,
  css,
  faces,
  size = '16:9',
  mode,
  selectedPath = null,
  onSelectPath,
  onChangeHtml,
  revealedSteps,
  onStageClick,
}: SlideCanvasProps) {
  const scopeId = useId().replace(/:/g, '');
  const scopeClass = `fb-slide-scope-${scopeId}`;
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [selectedRect, setSelectedRect] = useState<CanvasRect | null>(null);
  const [hoverRect, setHoverRect] = useState<CanvasRect | null>(null);
  const { editingPath, startInlineEdit, commitInlineEdit, bumpInlineFontSize, alignText } =
    useInlineEdit(contentRef, containerRef, slide, mode === 'edit' ? onChangeHtml : undefined);

  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);

  const canvas = slideDimensions(size);
  const { width, height } = canvas;

  useDeckFonts(faces);

  useLayoutEffect(() => {
    const node = containerRef.current;

    if (!node) return;

    const update = () => {
      const rect = node.getBoundingClientRect();

      if (rect.width > 0 && rect.height > 0) {
        setScale(Math.min(rect.width / width, rect.height / height));
      } else if (rect.width > 0) {
        setScale(rect.width / width);
      }
    };

    update();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);

      ro.observe(node);

      return () => ro.disconnect();
    }

    return undefined;
  }, [width, height]);

  const sanitized = useMemo(() => sanitizeSlideHtml(slide.html, slide.id), [slide.html, slide.id]);
  const scopedCss = useMemo(() => scopeDeckCss(css, `.${scopeClass}`), [css, scopeClass]);

  useLayoutEffect(() => {
    const root = contentRef.current;

    if (!root) return;

    hydrateSlideCustomElements(root, scopeId);
  }, [sanitized.html, scopeId]);

  useEffect(() => {
    const root = contentRef.current;

    if (!root || mode !== 'present' || revealedSteps === undefined) return;

    const section = root.querySelector('section');

    if (!section) return;

    Array.from(section.querySelectorAll<HTMLElement>('.fragment'))
      .sort((a, b) => fragmentOrder(a) - fragmentOrder(b))
      .forEach((el, index) => {
        el.classList.toggle('visible', index < revealedSteps);
        el.classList.toggle('current-fragment', index === revealedSteps - 1);
      });
  }, [mode, sanitized.html, revealedSteps]);

  const onSelectPathRef = useRef(onSelectPath);

  useEffect(() => {
    onSelectPathRef.current = onSelectPath;
  }, [onSelectPath]);

  const refreshSelection = useCallback(() => {
    if (mode !== 'edit') {
      setSelectedRect(null);

      return;
    }

    const section = contentRef.current?.querySelector('section');

    if (!section || !selectedPath) {
      setSelectedRect(null);

      return;
    }

    const el = resolveElementByPath(section, selectedPath);

    if (!el || el === section) {
      onSelectPathRef.current?.(null, null);
      setSelectedRect(null);

      return;
    }

    const nextRect = rectInCanvas(el, section, scale);

    setSelectedRect((prev) =>
      prev &&
      Math.abs(prev.x - nextRect.x) < 0.5 &&
      Math.abs(prev.y - nextRect.y) < 0.5 &&
      Math.abs(prev.w - nextRect.w) < 0.5 &&
      Math.abs(prev.h - nextRect.h) < 0.5
        ? prev
        : nextRect,
    );

    onSelectPathRef.current?.(
      selectedPath,
      measureSelectedElement(el, section, selectedPath, scale),
    );
  }, [mode, scale, selectedPath]);

  useLayoutEffect(() => {
    refreshSelection();
  }, [refreshSelection, sanitized.html]);

  useLayoutEffect(() => {
    if (!editingPath || typeof ResizeObserver === 'undefined') return;

    const section = contentRef.current?.querySelector('section');
    const el = section && resolveElementByPath(section, editingPath);

    if (!el) return;

    const observer = new ResizeObserver(refreshSelection);

    observer.observe(el);

    return () => observer.disconnect();
  }, [editingPath, refreshSelection]);

  const hitAt = (target: EventTarget | null) => {
    const section = contentRef.current?.querySelector('section');
    const el = section && findSelectableTarget(target, section);
    const path = el && elementPathFrom(section, el);

    return path ? { section, el, path } : null;
  };

  const handleStageMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    const hit = mode === 'edit' && !editingPath ? hitAt(event.target) : null;

    setHoverRect(
      hit && hit.path !== selectedPath ? rectInCanvas(hit.el, hit.section, scale) : null,
    );
  };

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (mode === 'present') {
      onStageClick?.();

      return;
    }

    if (mode !== 'edit') return;

    if (editingPath) {
      if (event.target instanceof Element && event.target.closest('[contenteditable]')) return;

      commitInlineEdit();
    }

    const hit = hitAt(event.target);

    setSelectedRect(hit && rectInCanvas(hit.el, hit.section, scale));

    onSelectPath?.(
      hit?.path ?? null,
      hit && measureSelectedElement(hit.el, hit.section, hit.path, scale),
    );
  };

  const handleStageDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const hit = mode === 'edit' ? hitAt(event.target) : null;

    if (!hit) return;

    onSelectPath?.(hit.path, measureSelectedElement(hit.el, hit.section, hit.path, scale));
    startInlineEdit(hit.el, hit.path);
  };

  const handleMouseDownMove = (event: ReactMouseEvent) => {
    if (mode !== 'edit' || !selectedPath || editingPath || !onChangeHtml || event.button !== 0) {
      return;
    }

    const hit = hitAt(event.target);

    if (hit?.path !== selectedPath) return;

    event.preventDefault();
    event.stopPropagation();

    beginDragMove(event.clientX, event.clientY, {
      section: hit.section,
      slideHtml: slide.html,
      selectedPath,
      scale,
      canvas,
      onRect: setSelectedRect,
      onGuides: setSnapGuides,
      onCommitHtml: onChangeHtml,
    });
  };

  const handleMouseDownResize = (handle: string, event: ReactMouseEvent) => {
    const section = contentRef.current?.querySelector('section');

    if (mode !== 'edit' || !selectedPath || !onChangeHtml || !section) return;

    event.preventDefault();
    event.stopPropagation();

    beginResize(handle, event.clientX, event.clientY, {
      section,
      slideHtml: slide.html,
      selectedPath,
      scale,
      onRect: setSelectedRect,
      onCommitHtml: onChangeHtml,
    });
  };

  const handleMouseDownRotate = (event: ReactMouseEvent) => {
    const section = contentRef.current?.querySelector('section');

    if (mode !== 'edit' || !selectedPath || !onChangeHtml || !section) return;

    event.preventDefault();
    event.stopPropagation();

    beginRotate({
      section,
      slideHtml: slide.html,
      selectedPath,
      onCommitHtml: onChangeHtml,
    });
  };

  return (
    <div
      className="fb-slides-canvas-host"
      data-mode={mode}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) commitInlineEdit();
      }}
      ref={containerRef}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <style>{scopedCss}</style>
      <div
        className="fb-slides-canvas-scaler"
        style={{
          width: `${width}px`,
          height: `${height}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          ...{ '--canvas-pixel': `${1 / scale}px` },
        }}
      >
        <div
          aria-label={mode === 'present' ? 'Current slide' : undefined}
          className={`fb-slides-canvas-content ${scopeClass}`}
          dangerouslySetInnerHTML={{ __html: sanitized.html }}
          onClick={handleStageClick}
          onDoubleClick={handleStageDoubleClick}
          onKeyDown={
            mode === 'present'
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') onStageClick?.();
                }
              : undefined
          }
          onMouseDown={handleMouseDownMove}
          onMouseLeave={() => setHoverRect(null)}
          onMouseMove={handleStageMouseMove}
          ref={contentRef}
          role={mode === 'present' ? 'button' : 'presentation'}
          style={{ width: `${width}px`, height: `${height}px` }}
          tabIndex={mode === 'present' ? 0 : undefined}
        />

        {mode === 'edit' && hoverRect ? (
          <div
            className="fb-slides-hover-box"
            style={{
              left: `${hoverRect.x}px`,
              top: `${hoverRect.y}px`,
              width: `${hoverRect.w}px`,
              height: `${hoverRect.h}px`,
            }}
          />
        ) : null}

        {mode === 'edit' && selectedRect ? (
          <div
            className={`fb-slides-selection-box ${editingPath ? 'is-editing' : ''}`}
            role="presentation"
            data-short={selectedRect.h * scale < 22}
            data-narrow={selectedRect.w * scale < 22}
            style={{
              left: `${selectedRect.x}px`,
              top: `${selectedRect.y}px`,
              width: `${selectedRect.w}px`,
              height: `${selectedRect.h}px`,
            }}
          >
            {!editingPath ? (
              <>
                {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map((handle) => (
                  <button
                    aria-label={`Resize ${handle}`}
                    className={`fb-slides-handle fb-slides-handle--${handle} fb-slide-none`}
                    key={handle}
                    onMouseDown={(e) => handleMouseDownResize(handle, e)}
                    tabIndex={-1}
                    type="button"
                  />
                ))}
                <button
                  aria-label="Rotate element"
                  className="fb-slides-rotate-handle fb-slide-none"
                  onMouseDown={handleMouseDownRotate}
                  tabIndex={-1}
                  title="Drag to rotate (Shift for 15° steps)"
                  type="button"
                />
              </>
            ) : null}
          </div>
        ) : null}

        {mode === 'edit' && snapGuides.length > 0 ? (
          <div aria-hidden="true" className="fb-slides-guides-layer">
            {snapGuides.map((guide, i) =>
              guide.orientation === 'v' ? (
                <div
                  className="fb-slides-guide fb-slides-guide--v"
                  key={`v-${i}`}
                  style={{ left: `${guide.position}px` }}
                >
                  {guide.label ? <span>{guide.label}</span> : null}
                </div>
              ) : (
                <div
                  className="fb-slides-guide fb-slides-guide--h"
                  key={`h-${i}`}
                  style={{ top: `${guide.position}px` }}
                >
                  {guide.label ? <span>{guide.label}</span> : null}
                </div>
              ),
            )}
          </div>
        ) : null}
      </div>
      {mode === 'edit' && editingPath && selectedRect ? (
        <TextFormatToolbar
          below={selectedRect.y * scale < 52}
          onAlign={alignText}
          onBumpFontSize={bumpInlineFontSize}
          onCommit={commitInlineEdit}
        />
      ) : null}
    </div>
  );
}
