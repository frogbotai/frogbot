'use client';

import './undoToast.css';

import { GlowSpinner } from '../../../components/glow-spinner.js';
import type { UndoToastState } from './undoToasts.js';

/**
 * The Undo button of an undo toast: "Undo", then a spinner and "Undoing…" while it runs. A toast
 * with an `extra` button shows it before Undo.
 */
export function UndoToastAction({
  labels,
  onUndo,
  state,
}: {
  labels: { undo: string; undoing: string };
  onUndo: () => void;
  state: UndoToastState;
}) {
  const undoing = state.status === 'undoing';
  const undo = (
    <button
      aria-busy={undoing}
      className="fb-undo-toast__action fb-slide-up-1"
      data-undo-id={state.id}
      disabled={undoing}
      onClick={(event) => {
        event.preventDefault();
        onUndo();
      }}
      type="button"
    >
      {undoing ? <GlowSpinner delay={200} size={12} /> : null}
      {undoing ? labels.undoing : labels.undo}
    </button>
  );

  if (!state.extra || undoing) return undo;
  const { label, run } = state.extra;

  return (
    <span className="fb-undo-toast__actions">
      <button
        className="fb-undo-toast__action fb-slide-up-1"
        onClick={(event) => {
          event.preventDefault();
          run();
        }}
        type="button"
      >
        {label}
      </button>
      {undo}
    </span>
  );
}
