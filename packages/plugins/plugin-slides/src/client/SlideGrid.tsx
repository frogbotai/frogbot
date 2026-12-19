'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@frogbotai/ui';
import { MoreHorizontalIcon, PlusSignIcon } from '@frogbotai/ui/icons';
import type { DragEvent } from 'react';

import type { SlideLayoutId } from '../layouts.js';
import { extractSlideTitle, isSlideSkipped, type SlideRecord, type SlidesDeck } from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';

export type SlideGridProps = {
  deck: SlidesDeck;
  activeIndex: number;
  readOnly: boolean;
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
          className={`fb-slides-grid__card ${idx === activeIndex ? 'is-active' : ''} ${isSlideSkipped(slide) ? 'is-skipped' : ''}`}
          draggable={!readOnly}
          key={slide.id}
          onDragOver={(e) => e.preventDefault()}
          onDragStart={onDragStart(idx)}
          onDrop={onDrop(idx)}
        >
          <button
            className="fb-slides-grid__thumb-btn fb-slide-none"
            aria-label={`Open slide ${idx + 1}, ${extractSlideTitle(slide, idx)}`}
            aria-current={idx === activeIndex ? 'true' : undefined}
            onClick={() => onOpenSlide(idx)}
            type="button"
          >
            <span className="fb-slides-grid__thumb" inert>
              <SlideCanvas
                css={deck.css}
                faces={deck.faces}
                mode="thumbnail"
                size={deck.size}
                slide={slide}
              />
              {isSlideSkipped(slide) ? <span className="fb-slides-badge">Skipped</span> : null}
              {deck.cover === slide.id ? (
                <span className="fb-slides-badge is-cover">Cover</span>
              ) : null}
            </span>
          </button>
          <div className="fb-slides-grid__meta">
            <span className="fb-slides-grid__num">{idx + 1}</span>
            <span className="fb-slides-grid__title">{extractSlideTitle(slide, idx)}</span>
            {!readOnly ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    aria-label={`Actions for slide ${idx + 1}`}
                    className="fb-slides-grid__actions fb-slide-up-1"
                    type="button"
                  >
                    <MoreHorizontalIcon aria-hidden size={16} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => onDuplicateSlide(idx)}>
                    Duplicate slide
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => onToggleSkip(idx, { skipped: !isSlideSkipped(slide) })}
                  >
                    {isSlideSkipped(slide) ? 'Show slide' : 'Skip slide'}
                  </DropdownMenuItem>
                  {slideCount > 1 ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => onDeleteSlide(idx)}>
                        Delete slide
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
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
          <PlusSignIcon aria-hidden size={16} /> New slide
        </button>
      ) : null}
    </div>
  );
}
