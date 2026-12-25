'use client';

import { type ReactNode, type RefObject, useCallback } from 'react';

import type {
  RecordPanelCellEditSlot,
  RecordPanelForm,
  RecordPanelGuardOptions,
  RecordPanelState,
} from './types.js';
import { useCellEdit } from './useCellEdit.js';
import { useLeaveConfirm } from './useLeaveConfirm.client.js';

/**
 * Runs an action that leaves the open record once no typing would be lost: it waits for a pending
 * cell edit, saves an autosave form, and otherwise asks.
 */
export function useLeaveGuard({
  formRef,
  rerender,
  stateRef,
}: {
  formRef: RefObject<RecordPanelForm | undefined>;
  rerender: (id: string, collection: string) => void;
  stateRef: RefObject<RecordPanelState>;
}): {
  askToLeave: (
    action: () => void,
    id: string | undefined,
    collection: string,
    held?: () => void,
  ) => void;
  cellEdit: RecordPanelCellEditSlot;
  guardIn: (action: () => void, collection: string, options?: RecordPanelGuardOptions) => void;
  leaveModal: ReactNode;
} {
  const { ask: confirmLeave, modal: leaveModal } = useLeaveConfirm();
  const { afterCellEdit, slot: cellEdit } = useCellEdit();

  const askToLeave = useCallback(
    (action: () => void, id: string | undefined, collection: string, held?: () => void) =>
      confirmLeave(
        id === undefined
          ? action
          : () => {
              formRef.current = undefined;
              rerender(id, collection);
              action();
            },
        held,
      ),
    [confirmLeave, formRef, rerender],
  );

  const guardIn = useCallback(
    (action: () => void, collection: string, options?: RecordPanelGuardOptions) => {
      const noAsk = options?.ask === false;
      const held = () => options?.held?.();

      if (noAsk && cellEdit.cellEditPending()) return void held();

      afterCellEdit(() => {
        const id = options?.record === undefined ? undefined : String(options.record);
        const current = stateRef.current;
        const isOpen =
          id === undefined ||
          (current.mode === 'edit' && current.id === id && current.collection === collection);

        const form = formRef.current;

        if (!form?.modified || !isOpen) return void action();

        const stay = noAsk ? held : () => askToLeave(action, id, collection, held);

        if (form.autosave && form.flush) {
          void form.flush().then((saved) => {
            const after = formRef.current;

            if (saved && (after === form || !after?.modified)) action();
            else stay();
          }, stay);
        } else {
          stay();
        }
      }, held);
    },
    [afterCellEdit, askToLeave, cellEdit, formRef, stateRef],
  );

  return { askToLeave, cellEdit, guardIn, leaveModal };
}
