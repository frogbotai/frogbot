'use client';

import { useModal } from '@payloadcms/ui';
import { type RefObject, useEffect, useRef } from 'react';

import { isInOpenMenu, useSidePanelEscape } from '../../../components/side-panel-bar.js';
import { isInsideOpenModal, isPlainKey, isTyping } from './panelKeys.js';
import type { RecordPanelContextValue } from './RecordPanelProvider.client.js';
import { useRecordStepKeys } from './useRecordStepKeys.js';

/**
 * The open panel's keys: Esc leaves a field first and closes the panel second, `r` or F2 selects
 * the title, `j` and `k` step through the view's records. A key that goes to a menu, date picker
 * or dialog is left alone.
 */
export function usePanelKeys({
  asideRef,
  embedded,
  onTitleKey,
  open,
  panelRef,
  viewRef,
}: {
  asideRef: RefObject<HTMLElement | null>;
  embedded: boolean;
  /** Selects the title. Without it, `r` and F2 do nothing. */
  onTitleKey: (() => void) | undefined;
  open: boolean;
  panelRef: RefObject<RecordPanelContextValue>;
  viewRef: RefObject<HTMLElement | null>;
}): void {
  const { modalState } = useModal();

  const isLayerOpen = (event: KeyboardEvent) => {
    if (Object.values(modalState).some((modal) => modal?.isOpen)) return true;
    const target = event.target as Element | null;

    return Boolean(target?.closest('.rs__menu, .react-datepicker')) || isInsideOpenModal(target);
  };

  const leavesField = (event: KeyboardEvent) => {
    if (isLayerOpen(event) || document.querySelector('.react-datepicker-popper')) return true;
    const { target } = event;
    if (!isTyping(target)) return false;

    const aside = asideRef.current;

    if (aside?.contains(target)) {
      target.blur();
      aside.focus({ preventScroll: true });
      event.preventDefault();
    }

    return true;
  };

  useSidePanelEscape(
    open && !embedded ? () => window.setTimeout(() => panelRef.current.close(), 0) : undefined,
    leavesField,
  );

  const isLayerOpenRef = useRef(isLayerOpen);
  const onTitleKeyRef = useRef(onTitleKey);

  useEffect(() => {
    isLayerOpenRef.current = isLayerOpen;
    onTitleKeyRef.current = onTitleKey;
  });

  useEffect(() => {
    if (!open) return;

    let menuWasOpen = false;

    const onCapture = (event: KeyboardEvent) => {
      if (event.key === 'Escape') menuWasOpen = isInOpenMenu(event.target);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !event.defaultPrevented || menuWasOpen) return;
      if (event.isComposing || event.keyCode === 229) return;
      const { target } = event;
      const aside = asideRef.current;
      if (!aside || !isTyping(target) || !aside.contains(target)) return;
      if (document.activeElement !== target || isLayerOpenRef.current(event)) return;
      if (document.querySelector('.react-datepicker-popper')) return;
      target.blur();
      aside.focus({ preventScroll: true });
    };

    document.addEventListener('keydown', onCapture, true);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onCapture, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [asideRef, open]);

  useRecordStepKeys({ asideRef, isLayerOpenRef, open, openRecord: panelRef, viewRef });

  useEffect(() => {
    const aside = asideRef.current;
    if (!open || !aside) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'r' && event.key !== 'F2') return;
      if (event.defaultPrevented || !onTitleKeyRef.current) return;
      if (!isPlainKey(event) || event.shiftKey || isTyping(event.target)) return;
      if (isInOpenMenu(event.target) || isLayerOpenRef.current(event)) return;
      event.preventDefault();
      onTitleKeyRef.current();
    };

    aside.addEventListener('keydown', onKeyDown);

    return () => aside.removeEventListener('keydown', onKeyDown);
  }, [asideRef, open]);
}
