'use client';

import {
  useConfig,
  useDocumentInfo,
  useDocumentTitle,
  useFormModified,
  useLivePreviewContext,
  useStepNav,
} from '@payloadcms/ui';
import {
  cloneElement,
  createContext,
  isValidElement,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useLayoutEffect,
} from 'react';
import { createPortal } from 'react-dom';

import { useRefreshHold } from '../records/useLiveRefresh.js';
import { useRecordPanel } from './recordPanelContext.client.js';
import { useFlushDraft } from './saveDraft.js';
import { panelSaveMode } from './status.js';

/** Hands a client panel component `close` and `expand`, which can't cross from the server. */
export function PanelClientSlot({ children }: { children: ReactNode }) {
  const { close, collectionSlug, expand, openId } = useRecordPanel();
  const { id } = useDocumentInfo();

  if (!isValidElement<Record<string, unknown>>(children)) return children;

  return cloneElement(children, { close, collectionSlug, expand, id: id ?? openId ?? '' });
}

export type StepNav = ReturnType<typeof useStepNav>['stepNav'];

/** The breadcrumb the collection view around the panel keeps while a record is open. */
export const ViewStepNav = createContext<RefObject<StepNav | null> | undefined>(undefined);

/**
 * Tells the panel whether its form has unsaved edits, so switching and closing can ask first, the
 * record's title, for the back link of a record opened from it, and whether the form shows Live
 * Preview, so a re-render keeps it. On an autosave collection it hands over `flush` instead of
 * asking, so leaving saves the pending edit, and it saves a pending edit again when the browser
 * comes back online. Unsaved edits also hold the page's live refreshes: Next.js reloads the whole
 * page when a refresh fails, which would lose them.
 *
 * It loads the record's preferences up front: Payload reads them after every save, and a read that
 * fails offline never settles, which would stall every later save of the form.
 *
 * Payload's form names the record in the page's breadcrumb each time its title changes. Putting the
 * view's own back in the same update means a typed key never redraws the breadcrumb.
 */
export function PanelBridge() {
  const { setForm } = useRecordPanel();
  const { getEntityConfig } = useConfig();
  const { collectionSlug, getDocPreferences, id } = useDocumentInfo();
  const { isLivePreviewing } = useLivePreviewContext();
  const modified = useFormModified();
  const { title } = useDocumentTitle();
  const { setStepNav } = useStepNav();
  const viewStepNav = use(ViewStepNav);
  const flush = useFlushDraft();
  const editing = id !== undefined && id !== null && id !== '';
  const { autosave } = panelSaveMode(getEntityConfig({ collectionSlug: collectionSlug ?? '' }));

  useRefreshHold(modified);

  useLayoutEffect(() => {
    setForm({
      ...(autosave && editing ? { autosave: true, flush } : {}),
      modified,
      previewing: isLivePreviewing,
      title,
    });
  }, [autosave, editing, flush, isLivePreviewing, modified, setForm, title]);

  useLayoutEffect(() => () => setForm(undefined), [setForm]);

  useEffect(() => {
    if (viewStepNav?.current) setStepNav(viewStepNav.current);
  }, [setStepNav, title, viewStepNav]);

  useEffect(() => {
    if (editing) void getDocPreferences();
  }, [editing, getDocPreferences]);

  useEffect(() => {
    if (!autosave || !editing || !modified) return;

    const onOnline = () => void flush();

    window.addEventListener('online', onOnline);

    return () => window.removeEventListener('online', onOnline);
  }, [autosave, editing, flush, modified]);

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
