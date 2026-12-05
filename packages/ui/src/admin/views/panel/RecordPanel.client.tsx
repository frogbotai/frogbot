'use client';

import './RecordPanel.css';

import {
  LoadingOverlay,
  toast,
  useConfig,
  useDocumentEvents,
  useModal,
  usePreferences,
  useServerFunctions,
  useTranslation,
} from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { isInOpenMenu, useSidePanelEscape } from '../../../components/side-panel-bar.js';
import { clampPanelWidth, getPanelPreferenceKey, PANEL_WIDTH } from './config.js';
import { PanelConfig } from './PanelConfig.client.js';
import { PanelTargets } from './PanelSlots.client.js';
import { useRecordPanel } from './RecordPanelProvider.client.js';
import { adjacentRecord, viewRecordIds } from './recordSteps.js';
import type { RenderRecordPanelArgs, RenderRecordPanelResult } from './renderRecordPanel.js';

const RENDER_RECORD_PANEL = 'frogbot-render-record-panel';
const PANEL_DRAWER_SLUG = 'fb-record-panel';

/** Below this viewport width the panel covers the view. */
export const PANEL_FULL_SCREEN_BELOW = 768;

const baseClass = 'fb-record-panel';

function usePanelWidth(collectionSlug: string, initial: number) {
  const { getPreference, setPreference } = usePreferences();
  const key = getPanelPreferenceKey(collectionSlug);
  const [width, setWidth] = useState(initial);

  useEffect(() => {
    let active = true;

    void getPreference<{ width?: number } | undefined>(key).then((value) => {
      if (active && typeof value?.width === 'number') setWidth(clampPanelWidth(value.width));
    });

    return () => {
      active = false;
    };
  }, [getPreference, key]);

  const save = (next: number) => void setPreference(key, { width: next });

  return { save, setWidth, width };
}

function isInsideOpenModal(target: Element | null): boolean {
  return Boolean(target?.closest('.payload__modal-item, [role="dialog"], .popup__content'));
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest('input, textarea, select')))
  );
}

/**
 * The record side panel beside a collection view: Payload's edit view for the open record,
 * rendered on the server, in a resizable column whose width is saved per user and collection.
 * Below 768 px it covers the view.
 */
export function RecordPanel({ viewRef }: { viewRef: React.RefObject<HTMLElement | null> }) {
  const panel = useRecordPanel();
  const { collectionSlug, settings, state } = panel;
  const { config, getEntityConfig } = useConfig();
  const drafts = Boolean(getEntityConfig({ collectionSlug }).versions?.drafts);
  const { t } = useTranslation();
  const { modalState } = useModal();
  const { serverFunction } = useServerFunctions();
  const { mostRecentUpdate } = useDocumentEvents();
  const [content, setContent] = useState<{ key: string; Panel: ReactNode; record: string }>();
  const [loading, setLoading] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const savedRecord = useRef<string>(undefined);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  const targets = useMemo(() => ({ footer, header }), [footer, header]);
  const panelRef = useRef(panel);
  const { save, setWidth, width } = usePanelWidth(
    collectionSlug,
    settings ? settings.width : PANEL_WIDTH.default,
  );

  useEffect(() => {
    panelRef.current = panel;
  });

  const recordKey =
    state.mode === 'edit'
      ? `edit:${state.id}`
      : state.mode === 'create'
        ? `create:${state.key}`
        : '';

  const requestKey = state.mode === 'edit' ? `${recordKey}:${state.version ?? 0}` : recordKey;
  const shownRecord = content?.record;

  useLayoutEffect(() => {
    const saved = savedRecord.current;

    savedRecord.current = undefined;
    if (shownRecord && shownRecord !== saved && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [shownRecord]);

  useEffect(() => {
    const current = panelRef.current.state;

    if (current.mode === 'closed') {
      setContent(undefined);

      return;
    }

    const controller = new AbortController();
    const args: RenderRecordPanelArgs =
      current.mode === 'edit'
        ? { collectionSlug, id: current.id }
        : { collectionSlug, initialData: current.initialData };

    setLoading(true);

    void (serverFunction({ name: RENDER_RECORD_PANEL, args }) as Promise<RenderRecordPanelResult>)
      .then((result) => {
        if (controller.signal.aborted) return;

        if (!result || result.notFound) {
          toast.error(t('error:documentNotFound', { id: args.id ?? '' }));
          panelRef.current.reset();

          return;
        }

        setContent({ key: requestKey, Panel: result.Panel, record: recordKey });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        toast.error(error instanceof Error ? error.message : t('error:unspecific'));
        panelRef.current.reset();
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [collectionSlug, recordKey, requestKey, serverFunction, t]);

  useEffect(() => {
    if (!mostRecentUpdate || mostRecentUpdate.entitySlug !== collectionSlug) return;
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
      savedRecord.current = `edit:${id}`;
      current.switchTo(id);
    }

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
  }, [collectionSlug, config.routes.api, drafts, mostRecentUpdate]);

  const open = state.mode !== 'closed';
  const modalStateRef = useRef(modalState);

  useEffect(() => {
    modalStateRef.current = modalState;
  }, [modalState]);

  const isLayerOpen = (event: KeyboardEvent) => {
    if (Object.values(modalStateRef.current).some((modal) => modal?.isOpen)) return true;
    const target = event.target as Element | null;

    return Boolean(target?.closest('.rs__menu, .react-datepicker')) || isInsideOpenModal(target);
  };

  useSidePanelEscape(
    open ? () => window.setTimeout(() => panelRef.current.close(), 0) : undefined,
    isLayerOpen,
  );

  const isLayerOpenRef = useRef(isLayerOpen);

  useEffect(() => {
    isLayerOpenRef.current = isLayerOpen;
  });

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
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, viewRef]);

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

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.classList.toggle('collection-view--panel-open', open);
    view.style.setProperty('--fb-record-panel-width', `${width}px`);

    return () => view.classList.remove('collection-view--panel-open');
  }, [open, viewRef, width]);

  const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const right = asideRef.current?.getBoundingClientRect().right ?? window.innerWidth;
    let next = width;

    handle.setPointerCapture(event.pointerId);

    const move = (moveEvent: PointerEvent) => {
      next = clampPanelWidth(right - moveEvent.clientX);
      setWidth(next);
    };

    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      save(next);
    };

    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const resizeWithKeys = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 48 : 16;
    const delta = event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;
    if (!delta) return;
    event.preventDefault();
    const next = clampPanelWidth(width + delta);
    setWidth(next);
    save(next);
  };

  if (!open) return null;

  return (
    <aside
      aria-label="Record"
      className={baseClass}
      ref={asideRef}
      style={{ '--fb-record-panel-width': `${width}px` } as React.CSSProperties}
    >
      <button
        aria-label={`Resize panel, ${width} px`}
        className={`${baseClass}__resize fb-slide-none`}
        onKeyDown={resizeWithKeys}
        onPointerDown={startResize}
        type="button"
      />
      <div className={`${baseClass}__header`} ref={setHeader} />
      <div className={`${baseClass}__body`} ref={bodyRef}>
        {content ? (
          <PanelTargets value={targets}>
            <PanelConfig collectionSlug={collectionSlug} key={content.key}>
              {content.Panel}
            </PanelConfig>
          </PanelTargets>
        ) : null}
        {loading ? <LoadingOverlay /> : null}
      </div>
      <div className={`${baseClass}__footer`} ref={setFooter} />
    </aside>
  );
}
