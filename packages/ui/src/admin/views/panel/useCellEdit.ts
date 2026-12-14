import { useCallback, useMemo, useRef } from 'react';

import type { RecordPanelCellEdit, RecordPanelCellEditSlot } from './types.js';

/**
 * Holds the view's open cell edit beside the panel's form, so leaving waits for its save:
 * `afterCellEdit` runs `then` at once when nothing is pending, after the save when it saves, and
 * never when it fails, which leaves the cell open with its error.
 */
export function useCellEdit(): {
  afterCellEdit: (then: () => void) => void;
  slot: RecordPanelCellEditSlot;
} {
  const editRef = useRef<RecordPanelCellEdit | undefined>(undefined);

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

    if (!edit?.pending()) {
      then();

      return;
    }

    void edit.commit().then(
      (saved) => {
        if (saved) then();
      },
      () => undefined,
    );
  }, []);

  return { afterCellEdit, slot };
}
