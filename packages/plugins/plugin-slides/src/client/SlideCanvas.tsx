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

import {
  type ElementPath,
  elementPathFrom,
  patchElementInnerHtml,
  patchElementStyles,
  resolveElementByPath,
} from '../html-patch.js';
import { hydrateSlideCustomElements } from '../hydrate.js';
import { sanitizeSlideHtml, scopeDeckCss } from '../sanitizer.js';
import { slideDimensions, type SlideFace, type SlideRecord, type SlideSize } from '../schema.js';
import {
  type CanvasRect,
  findSelectableTarget,
  measureSelectedElement,
  rectInCanvas,
  type SelectedElementInfo,
  type SnapGuide,
  TEXT_TAGS,
} from './canvas-geometry.js';
import { beginDragMove, beginResize, beginRotate } from './canvas-interactions.js';
import { TextFormatToolbar } from './TextFormatToolbar.js';

export type { SelectedElementInfo } from './canvas-geometry.js';

const loadedFontHrefs = new Set<string>();

/** Ensures Google Fonts declared in `deck.faces` are loaded once in `<head>`. */
export function useDeckFonts(faces: Record<string, SlideFace> | undefined): void {
  useEffect(() => {
    if (!faces || typeof document === 'undefined') return;

    for (const face of Object.values(faces)) {
      if (!face.href || !face.href.startsWith('https://fonts.googleapis.com/css2?')) continue;

      if (loadedFontHrefs.has(face.href)) continue;

      const existing = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some(
        (el) => el.getAttribute('href') === face.href,
      );

      if (existing) {
        loadedFontHrefs.add(face.href);
        continue;
      }

      const link = document.createElement('link');

      link.rel = 'stylesheet';
      link.href = face.href;
      document.head.appendChild(link);
      loadedFontHrefs.add(face.href);
    }
  }, [faces]);
}

export type SlideCanvasProps = {
  slide: SlideRecord;
  css?: string;
  faces?: Record<string, SlideFace>;
  size?: SlideSize;
  mode: 'thumbnail' | 'edit' | 'present';
  /** Manual zoom multiplier (undefined = fit container automatically). */
  zoom?: number;
  selectedPath?: ElementPath | null;
  onSelectPath?: (path: ElementPath | null, info: SelectedElementInfo | null) => void;
  onChangeHtml?: (nextHtml: string) => void;
  /** In `present` mode, how many `.fragment` / `[data-build-in]` steps have been revealed. */
  revealedSteps?: number;
  /** Optional click handler for Present mode advancing. */
  onStageClick?: () => void;
  className?: string;
};

/** Scaled 1920×1080 or 1440×1080 slide renderer supporting thumbnail, present, and WYSIWYG edit modes. */
export function SlideCanvas({
  slide,
  css,
  faces,
  size = '16:9',
  mode,
  zoom,
  selectedPath = null,
  onSelectPath,
  onChangeHtml,
  revealedSteps,
  onStageClick,
  className,
}: SlideCanvasProps) {
  const scopeId = useId().replace(/:/g, '');
  const scopeClass = `fb-slide-scope-${scopeId}`;
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(0.5);
  const [selectedRect, setSelectedRect] = useState<CanvasRect | null>(null);
  const [hoverRect, setHoverRect] = useState<CanvasRect | null>(null);
  const [editingPath, setEditingPath] = useState<ElementPath | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);

  const { width, height } = slideDimensions(size);
  const scale = zoom !== undefined ? zoom : fitScale;

  useDeckFonts(faces);

  useLayoutEffect(() => {
    const node = containerRef.current;

    if (!node) return;

    const update = () => {
      const rect = node.getBoundingClientRect();

      if (rect.width > 0 && rect.height > 0) {
        setFitScale(Math.min(rect.width / width, rect.height / height));
      } else if (rect.width > 0) {
        setFitScale(rect.width / width);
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
  const scopedCss = useMemo(
    () => (css ? scopeDeckCss(css, `.${scopeClass}`) : ''),
    [css, scopeClass],
  );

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

    const steps = Array.from(section.querySelectorAll<HTMLElement>('.fragment, [data-build-in]'));

    steps.sort((a, b) => {
      const ia = Number.parseInt(
        a.getAttribute('data-fragment-index') ?? a.getAttribute('data-build-order') ?? '9999',
        10,
      );

      const ib = Number.parseInt(
        b.getAttribute('data-fragment-index') ?? b.getAttribute('data-build-order') ?? '9999',
        10,
      );

      return ia - ib;
    });

    steps.forEach((el, idx) => {
      const shown = idx < revealedSteps;

      el.classList.toggle('visible', shown);
      el.classList.toggle('current-fragment', idx === revealedSteps - 1);

      if (el.hasAttribute('data-build-in')) {
        el.setAttribute('data-build-visible', shown ? 'true' : 'false');
      }
    });
  }, [mode, sanitized.html, revealedSteps]);

  const onSelectPathRef = useRef(onSelectPath);

  useEffect(() => {
    onSelectPathRef.current = onSelectPath;
  }, [onSelectPath]);

  const refreshSelection = useCallback(() => {
    if (mode !== 'edit') {
      setSelectedRect((prev) => (prev === null ? prev : null));

      return;
    }

    const section = contentRef.current?.querySelector('section');

    if (!section || !selectedPath) {
      setSelectedRect((prev) => (prev === null ? prev : null));

      return;
    }

    const el = resolveElementByPath(section, selectedPath);

    if (!el || el === section) {
      setSelectedRect((prev) => (prev === null ? prev : null));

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

  useEffect(() => {
    setEditingPath(null);
  }, [slide.id]);

  const commitInlineEdit = useCallback(() => {
    if (!editingPath || !onChangeHtml) return;

    const section = contentRef.current?.querySelector('section');
    const el = section ? resolveElementByPath(section, editingPath) : null;

    if (el) {
      el.removeAttribute('contenteditable');

      const nextHtml = patchElementInnerHtml(slide.html, editingPath, el.innerHTML);

      if (nextHtml !== slide.html) onChangeHtml(nextHtml);
    }

    setEditingPath(null);
  }, [editingPath, onChangeHtml, slide.html]);

  const startInlineEdit = useCallback(
    (el: HTMLElement, path: ElementPath) => {
      if (mode !== 'edit' || el.hasAttribute('data-locked')) return;

      const tag = el.tagName.toLowerCase();

      if (!TEXT_TAGS.has(tag) && !el.hasAttribute('data-text')) return;

      el.setAttribute('contenteditable', 'true');
      el.focus();
      setEditingPath(path);
    },
    [mode],
  );

  useEffect(() => {
    if (!editingPath) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        commitInlineEdit();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [commitInlineEdit, editingPath]);

  const handleStageMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (mode !== 'edit' || editingPath) {
      setHoverRect(null);

      return;
    }

    const section = contentRef.current?.querySelector('section');

    if (!section) return;

    const hit = findSelectableTarget(event.target, section);

    if (!hit) {
      setHoverRect(null);

      return;
    }

    const hitPath = elementPathFrom(section, hit);

    if (hitPath === selectedPath) {
      setHoverRect(null);

      return;
    }

    setHoverRect(rectInCanvas(hit, section, scale));
  };

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (mode === 'present') {
      onStageClick?.();

      return;
    }

    if (mode !== 'edit') return;

    const section = contentRef.current?.querySelector('section');

    if (!section) return;

    if (editingPath) {
      const editingEl = resolveElementByPath(section, editingPath);

      if (editingEl && event.target instanceof Node && editingEl.contains(event.target)) {
        return;
      }

      commitInlineEdit();
    }

    const hit = findSelectableTarget(event.target, section);

    if (!hit) {
      onSelectPath?.(null, null);
      setSelectedRect(null);

      return;
    }

    const path = elementPathFrom(section, hit);

    if (!path) {
      onSelectPath?.(null, null);
      setSelectedRect(null);

      return;
    }

    setSelectedRect(rectInCanvas(hit, section, scale));
    onSelectPath?.(path, measureSelectedElement(hit, section, path, scale));
  };

  const handleStageDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (mode !== 'edit') return;

    const section = contentRef.current?.querySelector('section');

    if (!section) return;

    const hit = findSelectableTarget(event.target, section);

    if (!hit) return;

    const path = elementPathFrom(section, hit);

    if (!path) return;

    onSelectPath?.(path, measureSelectedElement(hit, section, path, scale));
    startInlineEdit(hit, path);
  };

  const handleMouseDownMove = (event: ReactMouseEvent) => {
    const section = contentRef.current?.querySelector('section');

    if (mode !== 'edit' || !selectedPath || editingPath || !onChangeHtml || !section) return;

    event.preventDefault();
    event.stopPropagation();

    beginDragMove(event.clientX, event.clientY, {
      section,
      slideHtml: slide.html,
      selectedPath,
      scale,
      width,
      height,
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

  const bumpInlineFontSize = (delta: number) => {
    if (!editingPath || !onChangeHtml) return;

    const section = contentRef.current?.querySelector('section');
    const el = section ? resolveElementByPath(section, editingPath) : null;

    if (!el) return;

    const cur = Number.parseFloat(window.getComputedStyle(el).fontSize) || 32;
    const next = Math.max(12, Math.min(240, Math.round(cur + delta)));

    el.style.fontSize = `${next}px`;
    onChangeHtml(patchElementStyles(slide.html, editingPath, { fontSize: `${next}px` }));
  };

  return (
    <div
      className={`fb-slides-canvas-host ${className ?? ''}`}
      data-mode={mode}
      ref={containerRef}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {scopedCss ? <style>{scopedCss}</style> : null}
      <div
        className="fb-slides-canvas-scaler"
        style={{
          width: `${width}px`,
          height: `${height}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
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
            onMouseDown={editingPath ? undefined : handleMouseDownMove}
            role="presentation"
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
            ) : (
              <TextFormatToolbar onBumpFontSize={bumpInlineFontSize} onCommit={commitInlineEdit} />
            )}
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
    </div>
  );
}
