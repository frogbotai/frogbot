import { useCallback, useMemo, useRef } from 'react';

import type { RecordPanelCellEdit, RecordPanelCellEditSlot } from './types.js';

type Waiting = { failed?: () => void; then: () => void };

/**
 * Holds the view's open cell edit beside the panel's form, so leaving waits for its save:
 * `afterCellEdit` runs `then` at once when nothing is pending, after the save when it saves, and
 * never when it fails, which leaves the cell open with its error and runs `failed` instead. While a
 * save is awaited, a later `then` replaces the earlier one, so a double click leaves once. Once the
 * edit stops pending or closes, the awaited `then` is dropped and the next one runs at once. A
 * `then` that is replaced or dropped runs its `failed`.
 */
export function useCellEdit(): {
  afterCellEdit: (then: () => void, failed?: () => void) => void;
  slot: RecordPanelCellEditSlot;
} {
  const editRef = useRef<RecordPanelCellEdit | undefined>(undefined);
  const waitingRef = useRef<Waiting | undefined>(undefined);

  const drop = useCallback(() => {
    const waiting = waitingRef.current;

    waitingRef.current = undefined;
    waiting?.failed?.();
  }, []);

  const slot = useMemo<RecordPanelCellEditSlot>(
    () => ({
      cellEditPending: () => editRef.current?.pending() ?? false,
      setCellEdit: (edit) => {
        editRef.current = edit;
        if (!edit) drop();
      },
    }),
    [drop],
  );

  const afterCellEdit = useCallback(
    (then: () => void, failed?: () => void) => {
      const edit = editRef.current;

      if (!edit?.pending()) {
        drop();
        then();

        return;
      }

      if (waitingRef.current) {
        waitingRef.current.failed?.();
        Object.assign(waitingRef.current, { failed, then });

        return;
      }

      const waiting: Waiting = { failed, then };

      waitingRef.current = waiting;

      const settle = (saved: boolean) => {
        if (waitingRef.current !== waiting) return;

        waitingRef.current = undefined;
        if (saved) waiting.then();
        else waiting.failed?.();
      };

      void edit.commit().then(settle, () => settle(false));
    },
    [drop],
  );

  return { afterCellEdit, slot };
}
