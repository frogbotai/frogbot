'use client';

import './RecordPanel.css';

import {
  useConfig,
  useDocumentEvents,
  useModal,
  useServerFunctions,
  useTranslation,
} from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  isInOpenMenu,
  SidePanelBar,
  useSidePanelEscape,
} from '../../../components/side-panel-bar.js';
import { useResizeHandle } from '../../../components/side-panel-resize.js';
import { PANEL_WIDTH } from './config.js';
import { PanelConfig } from './PanelConfig.client.js';
import { usePanelWidth, useTitleFocusRequests } from './panelHooks.js';
import { isInsideOpenModal, isPlainKey, isTyping } from './panelKeys.js';
import { type PanelError, PanelMessage } from './PanelMessage.client.js';
import { copyLayer, playCopy, usePanelPhase, usePinnedTop } from './panelMotion.js';
import { PanelSkeleton } from './PanelSkeleton.client.js';
import { PanelTargets } from './PanelSlots.client.js';
import { RecordPanelRecordScope, useRecordPanel } from './RecordPanelProvider.client.js';
import { adjacentRecord, revealRecord, viewRecordIds, viewRecordTitle } from './recordSteps.js';
import type { RenderRecordPanelArgs, RenderRecordPanelResult } from './renderRecordPanel.js';
import { TitleFocusContext } from './titleFocus.js';
import type { RecordPanelNav } from './types.js';
import { useDelayed } from './useDelayed.js';
import { useOnline } from './useOnline.js';
import { usePanelPlacement } from './usePanelPlacement.js';
import { usePanelSheet } from './usePanelSheet.js';
import { usePhone } from './usePhone.js';

const RENDER_RECORD_PANEL = 'frogbot-render-record-panel';
const PANEL_DRAWER_SLUG = 'fb-record-panel';

const LOADING_DELAY = 150;

const baseClass = 'fb-record-panel';

/**
 * The record side panel beside a collection view: Payload's edit view for the open record,
 * rendered on the server, in a resizable column whose width is saved per user and collection.
 * Below 768 px it covers the view. Esc leaves a field inside the panel first and closes the panel
 * second; `r` or F2 with the panel focused selects the title; `j` and `k` step through the view's
 * records and keep the open one in sight. A related record of another collection renders with
 * its own collection's panel, at the width saved for the view's collection.
 */
export function RecordPanel({ viewRef }: { viewRef: React.RefObject<HTMLElement | null> }) {
  const panel = useRecordPanel();
  const { collectionSlug, embedded, settings, state } = panel;
  const { config, getEntityConfig } = useConfig();
  const recordCollection = state.mode === 'closed' ? collectionSlug : state.collection;
  const drafts = Boolean(getEntityConfig({ collectionSlug: recordCollection })?.versions?.drafts);
  const { t } = useTranslation();
  const online = useOnline();
  const { modalState } = useModal();
  const { serverFunction } = useServerFunctions();
  const { mostRecentUpdate } = useDocumentEvents();
  const handledUpdate = useRef(mostRecentUpdate);
  const [content, setContent] = useState<{
    collection: string;
    key: string;
    nav?: RecordPanelNav;
    Panel: ReactNode;
    record: string;
  }>();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<PanelError & { record: string }>();
  const [retries, setRetries] = useState(0);
  const asideRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const savedRecord = useRef<string>(undefined);
  const pendingCopy = useRef<HTMLElement>(undefined);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  const targets = useMemo(() => ({ footer, header }), [footer, header]);
  const panelRef = useRef(panel);
  const { save, setWidth, width } = usePanelWidth(
    collectionSlug,
    settings ? settings.width : PANEL_WIDTH.default,
  );

  const serverFunctionRef = useRef(serverFunction);

  useEffect(() => {
    panelRef.current = panel;
    serverFunctionRef.current = serverFunction;
  });

  const recordKey =
    state.mode === 'edit'
      ? `edit:${state.collection}:${state.id}`
      : state.mode === 'create'
        ? `create:${state.key}`
        : '';

  const requestKey = state.mode === 'edit' ? `${recordKey}:${state.version ?? 0}` : recordKey;
  const shownRecord = content?.record;
  const titleFocus = useTitleFocusRequests(recordKey, state.mode, recordCollection);
  const { titleFocus: focusRequest } = panel;
  const requestTitle = useRef(titleFocus.request);

  useEffect(() => {
    requestTitle.current = titleFocus.request;
  });

  useEffect(() => {
    if (focusRequest) {
      requestTitle.current(`edit:${focusRequest.collection}:${focusRequest.id}`, true);
    }
  }, [focusRequest]);

  const typingAhead = state.mode === 'create' && shownRecord !== recordKey;

  useEffect(() => {
    if (!typingAhead) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const pending = titleFocus.pending.current;

      if (event.key.length !== 1 || !isPlainKey(event) || isTyping(event.target)) return;
      if (pending?.key !== recordKey) return;
      event.preventDefault();
      pending.text += event.key;
    };

    document.addEventListener('keydown', onKeyDown, true);

    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [recordKey, titleFocus.pending, typingAhead]);

  useLayoutEffect(() => {
    const saved = savedRecord.current;

    savedRecord.current = undefined;
    if (shownRecord && shownRecord !== saved && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [shownRecord]);

  useEffect(() => {
    const current = panelRef.current.state;

    if (current.mode === 'closed') return;

    const controller = new AbortController();
    const args: RenderRecordPanelArgs =
      current.mode === 'edit'
        ? { collectionSlug: current.collection, embedded, id: current.id }
        : { collectionSlug: current.collection, embedded, initialData: current.initialData };

    setLoading(true);
    setError(undefined);

    void (
      serverFunctionRef.current({
        name: RENDER_RECORD_PANEL,
        args,
      }) as Promise<RenderRecordPanelResult>
    )
      .then((result) => {
        if (controller.signal.aborted) return;

        if (!result || result.notFound) {
          setContent(undefined);
          setError({ kind: result?.trashed ? 'trashed' : 'missing', record: recordKey });

          return;
        }

        const body = bodyRef.current;
        const layer = body?.querySelector<HTMLElement>('.fb-record-panel__layer');
        const moved = layer && layer.dataset.record !== recordKey;
        const nav =
          moved && savedRecord.current !== recordKey ? panelRef.current.lastNav : undefined;

        if (body && layer && nav && nav !== 'switch') {
          pendingCopy.current = copyLayer(layer, nav, body.scrollTop);
        }

        setContent((last) => ({
          collection: args.collectionSlug,
          key: requestKey,
          nav: last?.record === recordKey ? last.nav : nav,
          Panel: result.Panel,
          record: recordKey,
        }));

        const createdId = current.mode === 'create' ? result.data?.id : undefined;

        if (createdId !== undefined && createdId !== null) {
          savedRecord.current = `edit:${args.collectionSlug}:${createdId}`;
          panelRef.current.switchTo(createdId);
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setContent(undefined);

        setError({
          kind: 'load',
          message: reason instanceof Error && reason.message ? reason.message : undefined,
          record: recordKey,
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [embedded, recordKey, requestKey, retries]);

  useEffect(() => {
    if (!mostRecentUpdate || handledUpdate.current === mostRecentUpdate) return;
    handledUpdate.current = mostRecentUpdate;
    if (mostRecentUpdate.entitySlug !== recordCollection) return;
    const current = panelRef.current;
    const doc = mostRecentUpdate.doc as { id?: number | string } | undefined;
    const id = doc?.id ?? mostRecentUpdate.id;
    if (id === undefined || id === null) return;

    const isCreate =
      current.state.mode === 'create' &&
      mostRecentUpdate.operation === 'create' &&
      (!mostRecentUpdate.drawerSlug || mostRecentUpdate.drawerSlug === PANEL_DRAWER_SLUG);

    const isUpdate = current.state.mode === 'edit' && String(id) === current.state.id;
    if (!isCreate && !isUpdate) return;

    if (isCreate) {
      savedRecord.current = `edit:${recordCollection}:${id}`;

      if (document.activeElement?.matches('.fb-record-panel-title__input')) {
        titleFocus.pending.current = {
          key: `edit:${recordCollection}:${id}`,
          select: false,
          text: '',
        };
      }

      current.switchTo(id);
    }

    if (recordCollection !== collectionSlug) return;

    void fetch(
      formatAdminURL({
        apiRoute: config.routes.api,
        path: `/${collectionSlug}/${encodeURIComponent(String(id))}?depth=1${drafts ? '&draft=true' : ''}`,
      }),
      { credentials: 'include' },
    )
      .then((response) => (response.ok ? response.json() : undefined))
      .then((saved: ({ id: number | string } & Record<string, unknown>) | undefined) => {
        if (saved) {
          panelRef.current.notify({
            doc: saved,
            operation: isCreate ? 'create' : 'update',
            type: 'saved',
          });
        }
      });
  }, [
    collectionSlug,
    config.routes.api,
    drafts,
    mostRecentUpdate,
    recordCollection,
    titleFocus.pending,
  ]);

  const open = state.mode !== 'closed';
  const { phase, settle } = usePanelPhase(open, !panel.embedded);
  const shown = phase !== 'closed';

  useEffect(() => {
    if (shown) return;
    setContent(undefined);
    setError(undefined);
  }, [shown]);

  const slow = useDelayed(loading, LOADING_DELAY);

  useLayoutEffect(() => {
    const copy = pendingCopy.current;
    pendingCopy.current = undefined;
    if (copy && bodyRef.current) playCopy(bodyRef.current, copy);
  }, [content]);

  usePinnedTop(asideRef, shown && !panel.embedded);
  const modalStateRef = useRef(modalState);

  useEffect(() => {
    modalStateRef.current = modalState;
  }, [modalState]);

  const isLayerOpen = (event: KeyboardEvent) => {
    if (Object.values(modalStateRef.current).some((modal) => modal?.isOpen)) return true;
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
    open && !panel.embedded
      ? () => window.setTimeout(() => panelRef.current.close(), 0)
      : undefined,
    leavesField,
  );

  const isLayerOpenRef = useRef(isLayerOpen);

  useEffect(() => {
    isLayerOpenRef.current = isLayerOpen;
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
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const step = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
      if (!step || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target) || isInOpenMenu(event.target) || isLayerOpenRef.current(event)) {
        return;
      }

      const { openId } = panelRef.current;
      const view = viewRef.current;
      if (!openId || !view) return;
      const next = adjacentRecord(viewRecordIds(view, asideRef.current), openId, step);
      if (!next) return;
      event.preventDefault();
      panelRef.current.open(next);
      requestAnimationFrame(() => revealRecord(view, next, asideRef.current));
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, viewRef]);

  const linkedRecord = useRef(panel.openId);

  useEffect(() => {
    const id = linkedRecord.current;
    const view = viewRef.current;
    if (!id || !view) return;

    const reveal = () => revealRecord(view, id, asideRef.current);

    if (reveal()) return;

    const observer = new MutationObserver(() => {
      if (panelRef.current.openId !== id || reveal()) observer.disconnect();
    });

    observer.observe(view, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [viewRef]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const view = viewRef.current;
      if (!target || !view?.contains(target) || asideRef.current?.contains(target)) return;
      if (target.closest('[data-record-id], .fb-record, tbody tr, .popup, .popup__content')) return;
      panelRef.current.close();
    };

    document.addEventListener('pointerdown', onPointerDown, true);

    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, viewRef]);

  const phone = usePhone() && !panel.embedded;
  const { clampToView, layout, shownWidth } = usePanelPlacement({
    embedded: panel.embedded,
    phone,
    shown,
    viewRef,
    width,
  });

  usePanelSheet({
    asideRef,
    bodyRef,
    enabled: open && phone,
    onClose: () => panelRef.current.close(),
  });

  const focusTitleKey = useRef((_event: KeyboardEvent) => {});

  focusTitleKey.current = (event) => {
    if (event.key !== 'r' && event.key !== 'F2') return;
    if (event.defaultPrevented || typingAhead) return;
    if (!isPlainKey(event) || event.shiftKey || isTyping(event.target)) return;
    if (isInOpenMenu(event.target) || isLayerOpen(event)) return;
    event.preventDefault();
    titleFocus.request(recordKey, true);
  };

  useEffect(() => {
    const aside = asideRef.current;
    if (!open || !aside) return;

    const onKeyDown = (event: KeyboardEvent) => focusTitleKey.current(event);

    aside.addEventListener('keydown', onKeyDown);

    return () => aside.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const resize = useResizeHandle({
    clamp: clampToView,
    onCommit: save,
    onResize: setWidth,
    panelRef: asideRef,
    width: shownWidth,
  });

  const resetWidth = () => {
    const configured = settings ? settings.width : PANEL_WIDTH.default;

    setWidth(configured);
    save(configured);
  };

  if (!shown) return null;

  const failed = error?.record === recordKey ? error : undefined;
  const frame = !content || failed;
  const view = viewRef.current;
  const seededTitle =
    frame && panel.openId && view
      ? viewRecordTitle(view, panel.openId, {
          skip: asideRef.current,
          titleField: getEntityConfig({ collectionSlug: recordCollection })?.admin?.useAsTitle,
        })
      : '';

  const sections = (
    <>
      <div className={`${baseClass}__header`} ref={setHeader}>
        {frame ? (
          <SidePanelBar
            labels={{ close: t('general:close'), expand: 'Open full page' }}
            onClose={panel.close}
            onExpand={phone ? undefined : panel.expand}
          />
        ) : null}
      </div>
      {content && !failed && slow ? <div aria-hidden className={`${baseClass}__progress`} /> : null}
      {online ? null : (
        <div className={`${baseClass}__offline`} role="status">
          You&apos;re offline. Changes can&apos;t be saved.
        </div>
      )}
      <div
        aria-busy={loading || undefined}
        className={`${baseClass}__body`}
        data-loading={(content && !failed && slow) || undefined}
        ref={bodyRef}
      >
        {failed ? (
          <PanelMessage
            collectionSlug={recordCollection}
            error={failed}
            id={state.mode === 'edit' ? state.id : undefined}
            onClose={panel.close}
            onExpand={panel.expand}
            onRetry={() => setRetries((count) => count + 1)}
          />
        ) : content ? (
          <RecordPanelRecordScope collection={content.collection}>
            <PanelTargets value={targets}>
              <TitleFocusContext value={titleFocus.value}>
                <div
                  className={`${baseClass}__layer`}
                  data-nav={content.nav}
                  data-record={content.record}
                  inert={!online}
                  key={content.record}
                >
                  <PanelConfig collectionSlug={content.collection} key={content.key}>
                    {content.Panel}
                  </PanelConfig>
                </div>
              </TitleFocusContext>
            </PanelTargets>
          </RecordPanelRecordScope>
        ) : slow ? (
          <PanelSkeleton collectionSlug={recordCollection} title={seededTitle} />
        ) : null}
      </div>
      <div className={`${baseClass}__footer`} ref={setFooter} />
    </>
  );

  if (panel.embedded) {
    return (
      <section
        aria-label="Record"
        className={`${baseClass} ${baseClass}--embedded`}
        ref={asideRef}
        tabIndex={-1}
      >
        {sections}
      </section>
    );
  }

  return (
    <>
      {layout === 'sheet' ? (
        <div
          aria-hidden
          className={`${baseClass}__scrim`}
          data-phase={phase}
          onClick={() => panel.close()}
        />
      ) : null}
      <aside
        aria-label="Record"
        aria-modal={layout === 'sheet' || undefined}
        className={baseClass}
        data-layout={layout}
        data-phase={phase}
        onAnimationEnd={settle}
        ref={asideRef}
        role={layout === 'sheet' ? 'dialog' : undefined}
        style={{ '--fb-record-panel-width': `${shownWidth}px` } as React.CSSProperties}
        tabIndex={-1}
      >
        {layout === 'sheet' ? (
          <div aria-hidden className={`${baseClass}__grabber`} />
        ) : (
          <button
            aria-label={`Resize panel, ${shownWidth} px`}
            className={`${baseClass}__resize fb-slide-none`}
            onDoubleClick={resetWidth}
            title="Drag to resize, double-click to reset"
            type="button"
            {...resize}
          />
        )}
        {sections}
      </aside>
    </>
  );
}
