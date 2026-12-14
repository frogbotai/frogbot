import { useCallback, useMemo, useRef } from 'react';

import type { RecordPanelCellEdit, RecordPanelCellEditSlot } from './types.js';

type Waiting = { then: () => void };

/**
 * Holds the view's open cell edit beside the panel's form, so leaving waits for its save:
 * `afterCellEdit` runs `then` at once when nothing is pending, after the save when it saves, and
 * never when it fails, which leaves the cell open with its error. While a save is awaited, a later
 * `then` replaces the earlier one, so a double click leaves once. Once the edit stops pending or
 * closes, the awaited `then` is dropped and the next one runs at once.
 */
export function useCellEdit(): {
  afterCellEdit: (then: () => void) => void;
  slot: RecordPanelCellEditSlot;
} {
  const editRef = useRef<RecordPanelCellEdit | undefined>(undefined);
  const waitingRef = useRef<Waiting | undefined>(undefined);

  const slot = useMemo<RecordPanelCellEditSlot>(
    () => ({
      cellEditPending: () => editRef.current?.pending() ?? false,
      setCellEdit: (edit) => {
        editRef.current = edit;
        if (!edit) waitingRef.current = undefined;
      },
    }),
    [],
  );

  const afterCellEdit = useCallback((then: () => void) => {
    const edit = editRef.current;

    if (!edit?.pending()) {
      waitingRef.current = undefined;
      then();

      return;
    }

    if (waitingRef.current) {
      waitingRef.current.then = then;

      return;
    }

    const waiting: Waiting = { then };

    waitingRef.current = waiting;

    const settle = (saved: boolean) => {
      if (waitingRef.current !== waiting) return;

      waitingRef.current = undefined;
      if (saved) waiting.then();
    };

    void edit.commit().then(settle, () => settle(false));
  }, []);

  return { afterCellEdit, slot };
}
