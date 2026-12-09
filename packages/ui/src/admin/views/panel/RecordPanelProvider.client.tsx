'use client';

import {
  ConfirmationModal,
  useConfig,
  useModal,
  useRouter,
  useSearchParams,
  useTranslation,
} from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import {
  createContext,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { shallowRouteState } from '../../utilities/shallowRoute.js';
import { useNotify } from '../notify.js';
import { getPanelSettings } from './config.js';
import type {
  RecordPanelContextValue,
  RecordPanelEvent,
  RecordPanelForm,
  RecordPanelNav,
  RecordPanelOpenOptions,
  RecordPanelParent,
  RecordPanelState,
  RecordPanelTitleFocus,
} from './types.js';
import { useSidePanelRecord } from './useSidePanelRecord.js';

export type {
  RecordPanelContextValue,
  RecordPanelCreateOptions,
  RecordPanelEvent,
  RecordPanelForm,
  RecordPanelNav,
  RecordPanelOpenOptions,
  RecordPanelParent,
  RecordPanelTitleFocus,
} from './types.js';

const RecordPanelContext = createContext<RecordPanelContextValue | undefined>(undefined);

const LEAVE_MODAL = 'fb-record-panel-leave';

function editURL(adminRoute: string, collectionSlug: string, id?: number | string): string {
  return formatAdminURL({
    adminRoute,
    path: `/collections/${collectionSlug}/${id === undefined ? 'create' : encodeURIComponent(String(id))}`,
  });
}

function replaceRecordParam(id: string | undefined) {
  const url = new URL(window.location.href);
  if ((url.searchParams.get('record') ?? undefined) === id) return;
  if (id === undefined) url.searchParams.delete('record');
  else url.searchParams.set('record', id);

  window.history.replaceState({ [shallowRouteState]: true }, '', `${url.pathname}${url.search}`);
}

function isNewTabClick(event?: RecordPanelOpenOptions) {
  return Boolean(event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1));
}

function wantsTitle(options?: RecordPanelOpenOptions) {
  return options?.focus === 'title' || (options?.detail ?? 0) > 1;
}

const DOUBLE_CLICK_MS = 300;

let pendingClose: ReturnType<typeof setTimeout> | undefined;

/**
 * Opens a record from a card, chip or bar, or closes the panel when that record is already open,
 * so a second click on the open record puts it away. A mouse click waits out the double-click
 * window before closing, so the second click of a double click keeps the record open and selects
 * its title instead. A Cmd, Ctrl, Shift or middle click still opens the full page in a new tab.
 * List rows open with `open` only: a second click there edits.
 */
export function toggleRecord(
  panel: Pick<RecordPanelContextValue, 'close' | 'open' | 'openId'>,
  id: number | string,
  event?: RecordPanelOpenOptions,
): void {
  clearTimeout(pendingClose);
  pendingClose = undefined;

  if (panel.openId !== String(id) || isNewTabClick(event) || wantsTitle(event)) {
    panel.open(id, event);

    return;
  }

  if (event?.detail === 1) pendingClose = setTimeout(panel.close, DOUBLE_CLICK_MS);
  else panel.close();
}

/**
 * Holds the record a collection view has open in the side panel, once for the whole view: the
 * open id lives in `?record=<id>`, so reload, Back and shared links reopen it, and opening or
 * switching replaces the history entry. Records opened from inside the panel stack up in memory
 * only, for its back link, so a reload or shared link starts fresh. Views open records with
 * `useRecordPanel().open` and hear about saves with `useRecordPanelEvents`.
 */
export function RecordPanelProvider({
  children,
  collectionSlug,
  onClose,
  record,
}: {
  children: ReactNode;
  collectionSlug: string;
  /**
   * Runs the panel inside another side panel, such as the chat's: it shows `record` and leaves the
   * URL alone, moving to another record replaces that side panel's entry, and closing it calls
   * `onClose`.
   */
  onClose?: () => void;
  record?: string;
}) {
  const { config, getEntityConfig } = useConfig();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useTranslation();
  const report = useNotify();
  const { closeModal, openModal } = useModal();
  const adminRoute = config.routes.admin;
  const settings = getPanelSettings(getEntityConfig({ collectionSlug }));
  const embedded = onClose !== undefined;
  const enabled = embedded || settings !== false;
  const recordParam = embedded ? record : (searchParams.get('record') ?? undefined);

  const [state, setState] = useState<RecordPanelState>(() =>
    enabled && recordParam ? { id: recordParam, mode: 'edit' } : { mode: 'closed' },
  );

  const onCloseRef = useRef(onClose);
  const { follow, rename } = useSidePanelRecord(collectionSlug);

  const [stack, setStack] = useState<RecordPanelParent[]>([]);
  const [titleFocus, setTitleFocus] = useState<RecordPanelTitleFocus>();
  const [lastNav, setLastNav] = useState<RecordPanelNav>('switch');
  const formRef = useRef<RecordPanelForm | undefined>(undefined);
  const pendingRef = useRef<(() => void) | undefined>(undefined);
  const listenersRef = useRef(new Set<(event: RecordPanelEvent) => void>());
  const createKeyRef = useRef(0);
  const navigationRef = useRef(0);

  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!embedded || !record) return;

    const current = stateRef.current;

    if (current.mode === 'edit' && current.id === record) return;

    navigationRef.current += 1;
    formRef.current = undefined;
    setLastNav('switch');
    setStack([]);
    setState({ id: record, mode: 'edit' });
  }, [embedded, record]);

  useEffect(() => {
    if (!enabled || embedded) return;

    const live = new URL(window.location.href).searchParams.get('record') ?? undefined;

    if (live !== recordParam) return;

    const current = stateRef.current;

    if (recordParam) {
      if (current.mode === 'edit' && current.id === recordParam) return;

      navigationRef.current += 1;
      setLastNav('switch');
      setStack([]);
      setState({ id: recordParam, mode: 'edit' });

      return;
    }

    if (current.mode !== 'edit') return;

    navigationRef.current += 1;
    setStack([]);
    setState({ mode: 'closed' });
  }, [embedded, enabled, recordParam]);

  const go = useCallback(
    (
      next: RecordPanelState,
      parents: RecordPanelParent[] = [],
      { label, nav = 'switch' }: { label?: string; nav?: RecordPanelNav } = {},
    ) => {
      navigationRef.current += 1;
      formRef.current = undefined;
      setLastNav(nav);
      setStack(parents);
      setState(next);

      if (!embedded) replaceRecordParam(next.mode === 'edit' ? next.id : undefined);
      else if (next.mode === 'closed') onCloseRef.current?.();
      else if (next.mode === 'edit') follow(next.id, label);
    },
    [embedded, follow],
  );

  const rerender = useCallback((id: string) => {
    setState((current) =>
      current.mode === 'edit' && current.id === id
        ? { ...current, version: (current.version ?? 0) + 1 }
        : current,
    );
  }, []);

  const guard = useCallback<RecordPanelContextValue['guard']>(
    (action, record) => {
      const id = record === undefined ? undefined : String(record);
      const current = stateRef.current;
      const isOpen = id === undefined || (current.mode === 'edit' && current.id === id);

      if (!formRef.current?.modified || !isOpen) {
        action();

        return;
      }

      pendingRef.current =
        id === undefined
          ? action
          : () => {
              formRef.current = undefined;
              rerender(id);
              action();
            };

      openModal(LEAVE_MODAL);
    },
    [openModal, rerender],
  );

  const parentsFor = useCallback(
    (from: 'panel' | undefined): RecordPanelParent[] =>
      from === 'panel' && state.mode === 'edit'
        ? [
            ...stack,
            { collection: collectionSlug, id: state.id, title: formRef.current?.title ?? '' },
          ]
        : [],
    [collectionSlug, stack, state],
  );

  const open = useCallback<RecordPanelContextValue['open']>(
    (rawId, options) => {
      const id = String(rawId);
      const url = editURL(adminRoute, collectionSlug, id);

      if (isNewTabClick(options)) {
        window.open(url, '_blank', 'noopener');

        return;
      }

      if (!enabled) {
        router.push(url);

        return;
      }

      const current = stateRef.current;
      const focus = () => {
        if (wantsTitle(options)) setTitleFocus((last) => ({ id, key: (last?.key ?? 0) + 1 }));
      };

      if (current.mode === 'edit' && current.id === id) {
        focus();

        return;
      }

      guard(() => {
        go({ id, mode: 'edit' }, parentsFor(options?.from), {
          nav: options?.from === 'panel' ? 'push' : 'switch',
        });

        focus();
      });
    },
    [adminRoute, collectionSlug, enabled, go, guard, parentsFor, router],
  );

  const back = useCallback(() => {
    if (!stack.length) return;

    guard(() => {
      const navigation = navigationRef.current;
      const confirmed = Boolean(formRef.current?.modified);

      void (async () => {
        const remaining = [...stack];

        while (remaining.length) {
          const parent = remaining.pop()!;
          const response = await fetch(
            formatAdminURL({
              apiRoute: config.routes.api,
              path: `/${parent.collection}/${encodeURIComponent(parent.id)}?depth=0`,
            }),
            { credentials: 'include' },
          ).catch(() => undefined);

          if (navigationRef.current !== navigation) return;

          if (response?.ok) {
            const next = () =>
              go({ id: parent.id, mode: 'edit' }, remaining, { label: parent.title, nav: 'pop' });

            if (confirmed) next();
            else guard(next);

            return;
          }

          if (response?.status !== 403 && response?.status !== 404) {
            report.error(t('error:unspecific'));

            return;
          }
        }

        setStack([]);
      })();
    });
  }, [config.routes.api, go, guard, report, stack, t]);

  const create = useCallback<RecordPanelContextValue['create']>(
    (initialData, options) => {
      if (!enabled) {
        router.push(editURL(adminRoute, collectionSlug));

        return;
      }

      guard(() => {
        createKeyRef.current += 1;

        go({ initialData, key: createKeyRef.current, mode: 'create' }, parentsFor(options?.from), {
          nav: options?.from === 'panel' ? 'push' : 'switch',
        });
      });
    },
    [adminRoute, collectionSlug, enabled, go, guard, parentsFor, router],
  );

  const close = useCallback(() => {
    if (state.mode === 'closed') return;
    guard(() => go({ mode: 'closed' }));
  }, [go, guard, state.mode]);

  const reset = useCallback(() => go({ mode: 'closed' }), [go]);

  const reload = useCallback(
    (id: number | string) => {
      if (!formRef.current?.modified) rerender(String(id));
    },
    [rerender],
  );

  const switchTo = useCallback<RecordPanelContextValue['switchTo']>(
    (rawId, options) => {
      const id = String(rawId);
      const current = stateRef.current;

      if (
        options?.from !== undefined &&
        !(current.mode === 'edit' && current.id === String(options.from))
      ) {
        return;
      }

      navigationRef.current += 1;
      formRef.current = undefined;
      setLastNav('switch');
      setState({ id, mode: 'edit' });
      if (embedded) follow(id);
      else replaceRecordParam(id);
    },
    [embedded, follow],
  );

  const expand = useCallback(() => {
    if (state.mode === 'closed') return;
    const url = editURL(adminRoute, collectionSlug, state.mode === 'edit' ? state.id : undefined);

    guard(() => {
      navigationRef.current += 1;
      formRef.current = undefined;
      setStack([]);
      router.push(url);
    });
  }, [adminRoute, collectionSlug, guard, router, state]);

  const notify = useCallback((event: RecordPanelEvent) => {
    for (const listener of listenersRef.current) listener(event);
  }, []);

  const subscribe = useCallback((listener: (event: RecordPanelEvent) => void) => {
    listenersRef.current.add(listener);

    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const setForm = useCallback(
    (form: RecordPanelForm | undefined) => {
      formRef.current = form;

      const current = stateRef.current;

      if (embedded && form?.title && !form.modified && current.mode === 'edit') {
        rename(current.id, form.title);
      }
    },
    [embedded, rename],
  );

  const value = useMemo<RecordPanelContextValue>(
    () => ({
      back,
      close,
      collectionSlug,
      create,
      embedded,
      enabled,
      expand,
      guard,
      lastNav,
      notify,
      open,
      openId: state.mode === 'edit' ? state.id : undefined,
      parent: stack.at(-1),
      reload,
      reset,
      setForm,
      settings,
      state,
      subscribe,
      switchTo,
      titleFocus,
    }),
    [
      back,
      close,
      collectionSlug,
      create,
      embedded,
      enabled,
      expand,
      guard,
      lastNav,
      notify,
      open,
      reload,
      reset,
      setForm,
      settings,
      stack,
      state,
      subscribe,
      switchTo,
      titleFocus,
    ],
  );

  return (
    <RecordPanelContext value={value}>
      {children}
      <ConfirmationModal
        body={t('general:changesNotSaved')}
        cancelLabel={t('general:stayOnThisPage')}
        confirmLabel={t('general:leaveAnyway')}
        heading={t('general:leaveWithoutSaving')}
        modalSlug={LEAVE_MODAL}
        onCancel={() => {
          pendingRef.current = undefined;
          closeModal(LEAVE_MODAL);
        }}
        onConfirm={() => {
          const action = pendingRef.current;
          pendingRef.current = undefined;
          closeModal(LEAVE_MODAL);
          action?.();
        }}
      />
    </RecordPanelContext>
  );
}

const noop = () => undefined;

const CLOSED: RecordPanelContextValue = {
  back: noop,
  close: noop,
  collectionSlug: '',
  create: noop,
  embedded: false,
  enabled: false,
  expand: noop,
  guard: (action) => action(),
  lastNav: 'switch',
  notify: noop,
  open: noop,
  reload: noop,
  reset: noop,
  setForm: noop,
  settings: false,
  state: { mode: 'closed' },
  subscribe: () => noop,
  switchTo: noop,
};

/**
 * The record panel of the collection view around the caller: `open`, `create`, `close`,
 * `expand` and the open id. Outside a collection view it does nothing.
 */
export function useRecordPanel(): RecordPanelContextValue {
  return use(RecordPanelContext) ?? CLOSED;
}

/** Calls `listener` with each save and delete made in the panel. */
export function useRecordPanelEvents(listener: (event: RecordPanelEvent) => void): void {
  const { subscribe } = useRecordPanel();
  const ref = useRef(listener);

  useEffect(() => {
    ref.current = listener;
  });

  useEffect(() => subscribe((event) => ref.current(event)), [subscribe]);
}

/** A click handler that opens a record in the panel, or its edit page in a new tab. */
export function useOpenRecord(): (id: number | string) => (event: ReactMouseEvent) => void {
  const { open } = useRecordPanel();

  return useCallback(
    (id: number | string) => (event: ReactMouseEvent) => {
      if (event.button !== 0 && event.button !== 1) return;
      open(id, event.nativeEvent);
    },
    [open],
  );
}
