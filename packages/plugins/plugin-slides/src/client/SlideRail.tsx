'use client';

import type { DragEvent } from 'react';

import { SLIDE_LAYOUTS, type SlideLayoutId } from '../layouts.js';
import type { SlidesDeck } from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';

export type SlideRailProps = {
  deck: SlidesDeck;
  activeIndex: number;
  readOnly: boolean;
  addSlideMenuOpen: boolean;
  onToggleAddSlideMenu: () => void;
  onSelectSlide: (idx: number) => void;
  onAddSlide: (layoutId: SlideLayoutId, insertAfterIdx: number) => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteSlide: (idx: number) => void;
  onDragStart: (idx: number) => (event: DragEvent) => void;
  onDrop: (idx: number) => (event: DragEvent) => void;
};

/** Responsive left-side (or bottom-strip) slide thumbnail rail with drag-to-reorder and layout picker. */
export function SlideRail({
  deck,
  activeIndex,
  readOnly,
  addSlideMenuOpen,
  onToggleAddSlideMenu,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onDragStart,
  onDrop,
}: SlideRailProps) {
  const slideCount = deck.slides.length;

  return (
    <div className="fb-slides-rail-wrap">
      <ol aria-label="Slides" className="fb-slides-rail">
        {deck.slides.map((slide, idx) => (
          <li
            className={`fb-slides-rail__item ${idx === activeIndex ? 'is-active' : ''} ${slide.skipped ? 'is-skipped' : ''}`}
            draggable={!readOnly}
            key={slide.id}
            onDragOver={(e) => e.preventDefault()}
            onDragStart={onDragStart(idx)}
            onDrop={onDrop(idx)}
          >
            <button
              aria-current={idx === activeIndex ? 'true' : undefined}
              className="fb-slides-rail__btn fb-slide-none"
              onClick={() => onSelectSlide(idx)}
              type="button"
            >
              <span className="fb-slides-rail__num">{idx + 1}</span>
              <span className="fb-slides-rail__thumb">
                <SlideCanvas
                  css={deck.css}
                  faces={deck.faces}
                  mode="thumbnail"
                  size={deck.size}
                  slide={slide}
                />
                {slide.skipped ? <span className="fb-slides-rail__skip">Skipped</span> : null}
              </span>
            </button>
            {!readOnly ? (
              <div className="fb-slides-rail__quick">
                <button
                  className="fb-slide-up-1"
                  aria-label={`Duplicate slide ${idx + 1}`}
                  onClick={() => onDuplicateSlide(idx)}
                  title="Duplicate"
                  type="button"
                >
                  ⧉
                </button>
                {slideCount > 1 ? (
                  <button
                    className="fb-slide-up-1"
                    aria-label={`Delete slide ${idx + 1}`}
                    onClick={() => onDeleteSlide(idx)}
                    title="Delete"
                    type="button"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      {!readOnly ? (
        <div className="fb-slides-rail__footer">
          <button
            aria-expanded={addSlideMenuOpen}
            className="fb-slides-add-btn fb-slide-up-1"
            onClick={onToggleAddSlideMenu}
            type="button"
          >
            + Add slide
          </button>
          {addSlideMenuOpen ? (
            <div className="fb-slides-popover fb-slides-layout-popover" role="menu">
              <div className="fb-slides-popover__section">Choose layout</div>
              {SLIDE_LAYOUTS.map((layout) => (
                <button
                  className="fb-slide-right-1"
                  key={layout.id}
                  onClick={() => onAddSlide(layout.id, activeIndex)}
                  role="menuitem"
                  type="button"
                >
                  <strong>{layout.label}</strong>
                  <small>{layout.description}</small>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
