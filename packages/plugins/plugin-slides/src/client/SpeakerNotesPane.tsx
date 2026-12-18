'use client';

import { SLIDE_LIMITS } from '../schema.js';

export type StageFooterProps = {
  activeIndex: number;
  slideCount: number;
  tip: string;
  onPrev: () => void;
  onNext: () => void;
};

/** Bottom slide counter, previous/next navigation, and rotating helper tip below the stage. */
export function StageFooter({ activeIndex, slideCount, tip, onPrev, onNext }: StageFooterProps) {
  return (
    <div className="fb-slides-stage-bar">
      <div className="fb-slides-stage-nav">
        <button
          aria-label="Previous slide"
          className="fb-slide-left-1"
          disabled={activeIndex === 0}
          onClick={onPrev}
          type="button"
        >
          ←
        </button>
        <span className="fb-slides-stage-counter">
          {activeIndex + 1} / {slideCount}
        </span>
        <button
          aria-label="Next slide"
          className="fb-slide-right-1"
          disabled={activeIndex >= slideCount - 1}
          onClick={onNext}
          type="button"
        >
          →
        </button>
      </div>
      <span className="fb-slides-stage-tip">{tip}</span>
    </div>
  );
}

export type SpeakerNotesPaneProps = {
  slideId: string;
  slideIndex: number;
  notes: string;
  readOnly: boolean;
  onChangeNotes: (next: string) => void;
};

/** Collapsible speaker notes textarea below the slide stage with live character count. */
export function SpeakerNotesPane({
  slideId,
  slideIndex,
  notes,
  readOnly,
  onChangeNotes,
}: SpeakerNotesPaneProps) {
  return (
    <div className="fb-slides-notes">
      <div className="fb-slides-notes__header">
        <label htmlFor={`fb-notes-${slideId}`}>Speaker notes for slide {slideIndex + 1}</label>
        <span>
          {notes.length} / {SLIDE_LIMITS.maxNotesLength}
        </span>
      </div>
      <textarea
        id={`fb-notes-${slideId}`}
        maxLength={SLIDE_LIMITS.maxNotesLength}
        onChange={(e) => onChangeNotes(e.target.value)}
        placeholder="No speaker notes on this slide. Click to add talking points…"
        readOnly={readOnly}
        rows={3}
        value={notes}
      />
    </div>
  );
}
