'use client';

import { CopyIcon, DeleteIcon } from '@frogbotai/ui/icons';
import { type DragEvent, useEffect, useRef } from 'react';

import { extractSlideTitle, isSlideSkipped, type SlidesDeck } from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';

export type SlideRailProps = {
  deck: SlidesDeck;
  activeIndex: number;
  readOnly: boolean;
  onSelectSlide: (idx: number) => void;
  onDuplicateSlide: (idx: number) => void;
  onDeleteSlide: (idx: number) => void;
  onDragStart: (idx: number) => (event: DragEvent) => void;
  onDrop: (idx: number) => (event: DragEvent) => void;
};

/** Responsive left-side (or bottom-strip) slide thumbnail rail with drag-to-reorder. */
export function SlideRail({
  deck,
  activeIndex,
  readOnly,
  onSelectSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onDragStart,
  onDrop,
}: SlideRailProps) {
  const slideCount = deck.slides.length;
  const activeRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeIndex]);

  return (
    <div className="fb-slides-rail-wrap">
      <ol aria-label="Slides" className="fb-slides-rail">
        {deck.slides.map((slide, idx) => (
          <li
            className={`fb-slides-rail__item ${idx === activeIndex ? 'is-active' : ''} ${isSlideSkipped(slide) ? 'is-skipped' : ''}`}
            draggable={!readOnly}
            key={slide.id}
            ref={idx === activeIndex ? activeRef : undefined}
            onDragOver={(e) => e.preventDefault()}
            onDragStart={onDragStart(idx)}
            onDrop={onDrop(idx)}
          >
            <button
              aria-label={`Slide ${idx + 1}, ${extractSlideTitle(slide, idx)}${isSlideSkipped(slide) ? ', skipped' : ''}`}
              aria-current={idx === activeIndex ? 'true' : undefined}
              className="fb-slides-rail__btn fb-slide-none"
              onClick={() => onSelectSlide(idx)}
              type="button"
            >
              <span className="fb-slides-rail__num">{idx + 1}</span>
              <span className="fb-slides-rail__thumb" inert>
                <SlideCanvas
                  css={deck.css}
                  faces={deck.faces}
                  mode="thumbnail"
                  size={deck.size}
                  slide={slide}
                />
                {isSlideSkipped(slide) ? (
                  <span className="fb-slides-rail__skip">Skipped</span>
                ) : null}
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
                  <CopyIcon aria-hidden size={14} />
                </button>
                {slideCount > 1 ? (
                  <button
                    className="fb-slide-up-1"
                    aria-label={`Delete slide ${idx + 1}`}
                    onClick={() => onDeleteSlide(idx)}
                    title="Delete"
                    type="button"
                  >
                    <DeleteIcon aria-hidden size={14} />
                  </button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
