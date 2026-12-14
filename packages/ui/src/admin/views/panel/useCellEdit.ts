import { useCallback, useMemo, useRef } from 'react';

import type { RecordPanelCellEdit, RecordPanelCellEditSlot } from './types.js';

/**
 * Holds the view's open cell edit beside the panel's form, so leaving waits for its save:
 * `afterCellEdit` runs `then` at once when nothing is pending, after the save when it saves, and
 * never when it fails, which leaves the cell open with its error. While a save is awaited, a later
 * `then` replaces the earlier one, so a double click leaves once.
 */
export function useCellEdit(): {
  afterCellEdit: (then: () => void) => void;
  slot: RecordPanelCellEditSlot;
} {
  const editRef = useRef<RecordPanelCellEdit | undefined>(undefined);
  const waitingRef = useRef<(() => void) | undefined>(undefined);

  const slot = useMemo<RecordPanelCellEditSlot>(
    () => ({
      cellEditPending: () => editRef.current?.pending() ?? false,
      setCellEdit: (edit) => {
        editRef.current = edit;
      },
    }),
    [],
  );

  const afterCellEdit = useCallback((then: () => void) => {
    const edit = editRef.current;

    if (waitingRef.current) {
      waitingRef.current = then;

      return;
    }

    if (!edit?.pending()) {
      then();

      return;
    }

    waitingRef.current = then;

    void edit.commit().then(
      (saved) => {
        const next = waitingRef.current;

        waitingRef.current = undefined;
        if (saved) next?.();
      },
      () => {
        waitingRef.current = undefined;
      },
    );
  }, []);

  return { afterCellEdit, slot };
}
