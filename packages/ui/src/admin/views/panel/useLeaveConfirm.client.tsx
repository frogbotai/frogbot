'use client';

import { ConfirmationModal, useModal, useTranslation } from '@payloadcms/ui';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';

const LEAVE_MODAL = 'fb-record-panel-leave';

type Pending = { action: () => void; held?: () => void };

/**
 * The record panel's leave-without-saving confirm: `ask` opens it for `action`, which runs when the
 * person leaves anyway. `held` runs when they stay or close the dialog any other way, or when a
 * later `ask` replaces this one, or the dialog's owner unmounts.
 * Render `modal` once.
 */
export function useLeaveConfirm(): {
  ask: (action: () => void, held?: () => void) => void;
  modal: ReactNode;
} {
  const { t } = useTranslation();
  const { closeModal, modalState, openModal } = useModal();
  const pendingRef = useRef<Pending | undefined>(undefined);
  const shown = modalState[LEAVE_MODAL]?.isOpen ?? false;

  useEffect(() => {
    const pending = pendingRef.current;

    if (shown || !pending) return;

    pendingRef.current = undefined;
    pending.held?.();
  }, [shown]);

  useEffect(
    () => () => {
      const pending = pendingRef.current;

      pendingRef.current = undefined;
      pending?.held?.();
    },
    [],
  );

  const ask = useCallback(
    (action: () => void, held?: () => void) => {
      pendingRef.current?.held?.();
      pendingRef.current = { action, held };
      openModal(LEAVE_MODAL);
    },
    [openModal],
  );

  const settle = (leave: boolean) => {
    const pending = pendingRef.current;

    pendingRef.current = undefined;
    closeModal(LEAVE_MODAL);

    if (leave) pending?.action();
    else pending?.held?.();
  };

  const modal = (
    <ConfirmationModal
      body={t('general:changesNotSaved')}
      cancelLabel={t('general:stayOnThisPage')}
      confirmLabel={t('general:leaveAnyway')}
      heading={t('general:leaveWithoutSaving')}
      modalSlug={LEAVE_MODAL}
      onCancel={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );

  return { ask, modal };
}
