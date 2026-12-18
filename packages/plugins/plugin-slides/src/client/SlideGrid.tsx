'use client';

import type { DragEvent } from 'react';

import type { SlideLayoutId } from '../layouts.js';
import { extractSlideTitle, type SlideRecord, type SlidesDeck } from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';

export type SlideGridProps = {
  deck: SlidesDeck;
  activeIndex: number;
  readOnly: boolean;
  onSelectSlide: (idx: number) => void;
  onOpenSlide: (idx: number) => void;
  onAddSlide: (layoutId: SlideLayoutId, insertAfterIdx: number) => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteSlide: (idx: number) => void;
  onToggleSkip: (idx: number, patch: Partial<SlideRecord>) => void;
  onDragStart: (idx: number) => (event: DragEvent) => void;
  onDrop: (idx: number) => (event: DragEvent) => void;
};

/** Multi-column slide sorter Grid / Canvas view with drag-and-drop reorder and quick actions. */
export function SlideGrid({
  deck,
  activeIndex,
  readOnly,
  onSelectSlide,
  onOpenSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onToggleSkip,
  onDragStart,
  onDrop,
}: SlideGridProps) {
  const slideCount = deck.slides.length;

  return (
    <div aria-label="Slide grid" className="fb-slides-grid" role="region">
      {deck.slides.map((slide, idx) => (
        <div
          className={`fb-slides-grid__card ${idx === activeIndex ? 'is-active' : ''} ${slide.skipped ? 'is-skipped' : ''}`}
          draggable={!readOnly}
          key={slide.id}
          onDragOver={(e) => e.preventDefault()}
          onDragStart={onDragStart(idx)}
          onDrop={onDrop(idx)}
        >
          <button
            className="fb-slides-grid__thumb-btn fb-slide-none"
            onClick={() => onSelectSlide(idx)}
            onDoubleClick={() => onOpenSlide(idx)}
            type="button"
          >
            <span className="fb-slides-grid__thumb">
              <SlideCanvas
                css={deck.css}
                faces={deck.faces}
                mode="thumbnail"
                size={deck.size}
                slide={slide}
              />
              {slide.skipped ? <span className="fb-slides-badge">Skipped</span> : null}
              {deck.cover === slide.id ? (
                <span className="fb-slides-badge is-cover">Cover</span>
              ) : null}
            </span>
          </button>
          <div className="fb-slides-grid__meta">
            <span className="fb-slides-grid__num">{idx + 1}</span>
            <span className="fb-slides-grid__title">{extractSlideTitle(slide, idx)}</span>
            {!readOnly ? (
              <div className="fb-slides-grid__actions">
                <button
                  className="fb-slide-up-1"
                  onClick={() => onDuplicateSlide(idx)}
                  title="Duplicate slide"
                  type="button"
                >
                  Dup
                </button>
                <button
                  className="fb-slide-up-1"
                  onClick={() => onToggleSkip(idx, { skipped: !slide.skipped })}
                  title={slide.skipped ? 'Unskip slide' : 'Skip slide'}
                  type="button"
                >
                  {slide.skipped ? 'Show' : 'Skip'}
                </button>
                {slideCount > 1 ? (
                  <button
                    className="fb-slide-up-1"
                    onClick={() => onDeleteSlide(idx)}
                    title="Delete slide"
                    type="button"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ))}

      {!readOnly ? (
        <button
          className="fb-slides-grid__add fb-slide-up-1"
          onClick={() => onAddSlide('title-body', slideCount - 1)}
          type="button"
        >
          + New slide
        </button>
      ) : null}
    </div>
  );
}
