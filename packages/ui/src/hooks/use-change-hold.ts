'use client';

import { useEffect } from 'react';

let holds = 0;
const waiting = new Set<() => void>();

/**
 * Holds pushed record changes and live refreshes in this tab while `active`, such as during a drag,
 * while a cell editor is open, or while the record panel creates a record, so the page never
 * changes under a gesture. They apply once nothing holds.
 */
export function useChangeHold(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;

    holds += 1;

    return () => {
      holds -= 1;
      if (holds) return;

      const ready = [...waiting];

      waiting.clear();
      ready.forEach((run) => run());
    };
  }, [active]);
}

/** Runs `run` now when nothing holds changes, else once the last hold ends. Returns a cancel. */
export function whenChangesFree(run: () => void): () => void {
  if (!holds) {
    run();

    return () => undefined;
  }

  waiting.add(run);

  return () => waiting.delete(run);
}
