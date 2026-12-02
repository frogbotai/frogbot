'use client';

import { useDocumentInfo, useDocumentTitle, useFormModified } from '@payloadcms/ui';
import { cloneElement, createContext, isValidElement, type ReactNode, use, useEffect } from 'react';
import { createPortal } from 'react-dom';

import { useRecordPanel } from './RecordPanelProvider.client.js';

/** Hands a client panel component `close` and `expand`, which can't cross from the server. */
export function PanelClientSlot({ children }: { children: ReactNode }) {
  const { close, collectionSlug, expand, openId } = useRecordPanel();
  const { id } = useDocumentInfo();

  if (!isValidElement<Record<string, unknown>>(children)) return children;

  return cloneElement(children, { close, collectionSlug, expand, id: id ?? openId ?? '' });
}

/**
 * Tells the panel whether its form has unsaved edits, so switching and closing can ask first, and
 * the record's title, for the back link of a record opened from it.
 */
export function PanelBridge() {
  const { setForm } = useRecordPanel();
  const modified = useFormModified();
  const { title } = useDocumentTitle();

  useEffect(() => {
    setForm({ modified, title });
  }, [modified, setForm, title]);

  useEffect(() => () => setForm(undefined), [setForm]);

  return null;
}

/** The elements above and under the panel's scrolling body that the header and `footer` render into. */
export const PanelTargets = createContext<{
  footer: HTMLElement | null;
  header: HTMLElement | null;
}>({
  footer: null,
  header: null,
});

/**
 * Renders the panel header pinned above the scrolling body, outside Payload's fields, so nothing
 * Payload shows before its `BeforeFields` slot (the Account card, the trash banner) can sit above
 * it. It stays inside the form's React tree, so it reads the form and document state. A form in
 * the header submits only itself, as in the footer.
 */
export function PanelHeader({ children }: { children: ReactNode }) {
  const { header } = use(PanelTargets);
  if (!header) return null;

  return createPortal(
    <div className="fb-record-panel__header-content" onSubmit={(event) => event.stopPropagation()}>
      {children}
    </div>,
    header,
  );
}

/**
 * Renders the `footer` slot pinned under the panel's scrolling body. It stays inside the form's
 * React tree, so its components read the form and document like any other slot. A form in the
 * footer submits only itself: React would otherwise carry its submit up to the record's form.
 */
export function PanelFooter({ children }: { children: ReactNode }) {
  const { footer: target } = use(PanelTargets);
  if (!target) return null;

  return createPortal(
    <div className="fb-record-panel__footer-content" onSubmit={(event) => event.stopPropagation()}>
      {children}
    </div>,
    target,
  );
}
