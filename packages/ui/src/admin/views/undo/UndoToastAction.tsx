'use client';

import './undoToast.css';

import type { UndoToastState } from './undoToasts.js';

/** The Undo button of an undo toast: "Undo", then a spinner and "Undoing…" while it runs. */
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

  return (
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
      {undoing ? <span aria-hidden className="fb-undo-toast__spinner" /> : null}
      {undoing ? labels.undoing : labels.undo}
    </button>
  );
}
