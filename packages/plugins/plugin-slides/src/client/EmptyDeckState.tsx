'use client';

import type { RefObject } from 'react';

import { SLIDE_LAYOUTS, type SlideLayoutId } from '../layouts.js';

export type EmptyDeckStateProps = {
  rootRef: RefObject<HTMLDivElement | null>;
  streaming: boolean;
  onPickLayout: (layoutId: SlideLayoutId) => void;
  onFocusComposer?: () => void;
};

/** Empty deck layout picker ("Start your deck") and initial streaming skeleton ("Writing slides…"). */
export function EmptyDeckState({
  rootRef,
  streaming,
  onPickLayout,
  onFocusComposer,
}: EmptyDeckStateProps) {
  if (streaming) {
    return (
      <div className="fb-slides fb-slides--empty" ref={rootRef}>
        <div aria-live="polite" className="fb-slides-skeleton" role="status">
          <div className="fb-slides-skeleton__stage" />
          <p>Writing slides…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fb-slides fb-slides--empty" ref={rootRef}>
      <div className="fb-slides-empty">
        <h3>Start your deck</h3>
        <p>Pick a first slide, or ask the agent.</p>
        <div className="fb-slides-empty__grid">
          {SLIDE_LAYOUTS.map((layout) => (
            <button
              className="fb-slides-layout-card fb-slide-up-1"
              key={layout.id}
              onClick={() => onPickLayout(layout.id)}
              type="button"
            >
              <strong>{layout.label}</strong>
              <span>{layout.description}</span>
            </button>
          ))}
        </div>
        {onFocusComposer ? (
          <button
            className="fb-slides-empty__ask fb-slide-up-1"
            onClick={onFocusComposer}
            type="button"
          >
            Ask agent to build a deck
          </button>
        ) : null}
      </div>
    </div>
  );
}
