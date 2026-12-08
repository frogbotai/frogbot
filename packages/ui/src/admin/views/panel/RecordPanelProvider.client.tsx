'use client';

import {
  ConfirmationModal,
  useAuth,
  useConfig,
  useModal,
  useRouter,
  useSearchParams,
  useTranslation,
} from '@payloadcms/ui';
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

import { useNotify } from '../notify.js';
import { getPanelSettings } from './config.js';
import {
  CLOSED,
  editURL,
  formatRecordParam,
  isNewTabClick,
  liveParent,
  MAX_PANEL_PARENTS,
  opensInPanel,
  parseRecordParam,
  replaceRecordParam,
  scopeToCollection,
  stackOnto,
  wantsTitle,
} from './panelNavigation.js';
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

export { formatRecordParam, MAX_PANEL_PARENTS, parseRecordParam } from './panelNavigation.js';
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

const RecordScopeContext = createContext<RecordPanelContextValue | undefined>(undefined);

const LEAVE_MODAL = 'fb-record-panel-leave';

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
  const { permissions } = useAuth();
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
  const linked = embedded
    ? recordParam
      ? { collection: collectionSlug, id: recordParam }
      : undefined
    : parseRecordParam(recordParam, collectionSlug, (slug) =>
        config.collections.some((collection) => collection.slug === slug),
      );

  const linkedCollection = linked?.collection;
  const linkedId = linked?.id;

  const [state, setState] = useState<RecordPanelState>(() =>
    enabled && linked ? { ...linked, mode: 'edit' } : { mode: 'closed' },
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

    if (current.mode === 'edit' && current.id === record && current.collection === collectionSlug) {
      return;
    }

    navigationRef.current += 1;
    formRef.current = undefined;
    setLastNav('switch');
    setStack([]);
    setState({ collection: collectionSlug, id: record, mode: 'edit' });
  }, [collectionSlug, embedded, record]);

  useEffect(() => {
    if (!enabled || embedded) return;

    const live = new URL(window.location.href).searchParams.get('record') ?? undefined;

    if (live !== recordParam) return;

    const current = stateRef.current;

    if (linkedId !== undefined && linkedCollection !== undefined) {
      if (
        current.mode === 'edit' &&
        current.id === linkedId &&
        current.collection === linkedCollection
      ) {
        return;
      }

      navigationRef.current += 1;
      setLastNav('switch');
      setStack([]);
      setState({ collection: linkedCollection, id: linkedId, mode: 'edit' });

      return;
    }

    if (current.mode !== 'edit') return;

    navigationRef.current += 1;
    setStack([]);
    setState({ mode: 'closed' });
  }, [embedded, enabled, linkedCollection, linkedId, recordParam]);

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

      if (!embedded) {
        replaceRecordParam(
          next.mode === 'edit'
            ? formatRecordParam(collectionSlug, next.collection, next.id)
            : undefined,
        );
      } else if (next.mode === 'closed') onCloseRef.current?.();
      else if (next.mode === 'edit') follow(next.id, label, next.collection);
    },
    [collectionSlug, embedded, follow],
  );

  const rerender = useCallback((id: string, collection: string) => {
    setState((current) =>
      current.mode === 'edit' && current.id === id && current.collection === collection
        ? { ...current, version: (current.version ?? 0) + 1 }
        : current,
    );
  }, []);

  const guardIn = useCallback(
    (action: () => void, record: number | string | undefined, collection: string) => {
      const id = record === undefined ? undefined : String(record);
      const current = stateRef.current;
      const isOpen =
        id === undefined ||
        (current.mode === 'edit' && current.id === id && current.collection === collection);

      if (!formRef.current?.modified || !isOpen) {
        action();

        return;
      }

      pendingRef.current =
        id === undefined
          ? action
          : () => {
              formRef.current = undefined;
              rerender(id, collection);
              action();
            };

      openModal(LEAVE_MODAL);
    },
    [openModal, rerender],
  );

  const guard = useCallback<RecordPanelContextValue['guard']>(
    (action, record) => guardIn(action, record, collectionSlug),
    [collectionSlug, guardIn],
  );

  const parentsFor = useCallback(
    (from: 'panel' | undefined): RecordPanelParent[] =>
      from === 'panel' && state.mode === 'edit'
        ? [
            ...stack,
            { collection: state.collection, id: state.id, title: formRef.current?.title ?? '' },
          ]
        : [],
    [stack, state],
  );

  const targetCollection = useCallback(
    (options?: { collection?: string; from?: 'panel' }) => {
      const current = stateRef.current;

      return (
        options?.collection ??
        (options?.from === 'panel' && current.mode !== 'closed'
          ? current.collection
          : collectionSlug)
      );
    },
    [collectionSlug],
  );

  const hasPanel = useCallback(
    (collection: string) =>
      collection === collectionSlug
        ? enabled
        : opensInPanel(getEntityConfig({ collectionSlug: collection }), permissions, embedded),
    [collectionSlug, embedded, enabled, getEntityConfig, permissions],
  );

  const open = useCallback<RecordPanelContextValue['open']>(
    (rawId, options) => {
      const id = String(rawId);
      const collection = targetCollection(options);
      const url = editURL(adminRoute, collection, id);

      if (isNewTabClick(options)) {
        window.open(url, '_blank', 'noopener');

        return;
      }

      if (!hasPanel(collection)) {
        guard(() => router.push(url));

        return;
      }

      const current = stateRef.current;
      const focus = () => {
        if (wantsTitle(options)) {
          setTitleFocus((last) => ({ collection, id, key: (last?.key ?? 0) + 1 }));
        }
      };

      if (current.mode === 'edit' && current.id === id && current.collection === collection) {
        focus();

        return;
      }

      guard(() => {
        const next: RecordPanelState = { collection, id, mode: 'edit' };

        if (options?.from === 'panel') {
          const { label, nav, parents } = stackOnto(parentsFor('panel'), next);
          go(next, parents, { label, nav });
        } else {
          go(next, [], { nav: 'switch' });
        }

        focus();
      });
    },
    [adminRoute, go, guard, hasPanel, parentsFor, router, targetCollection],
  );

  const back = useCallback(() => {
    if (!stack.length) return;

    guard(() => {
      const navigation = navigationRef.current;
      const confirmed = Boolean(formRef.current?.modified);

      void liveParent(stack, config.routes.api).then((found) => {
        if (navigationRef.current !== navigation) return;

        if (found === 'failed') {
          report.error(t('error:unspecific'));
        } else if (found === 'none') {
          setStack([]);
        } else {
          const { parent, remaining } = found;
          const next = () =>
            go({ collection: parent.collection, id: parent.id, mode: 'edit' }, remaining, {
              label: parent.title,
              nav: 'pop',
            });

          if (confirmed) next();
          else guard(next);
        }
      });
    });
  }, [config.routes.api, go, guard, report, stack, t]);

  const create = useCallback<RecordPanelContextValue['create']>(
    (initialData, options) => {
      const collection = targetCollection(options);

      if (!hasPanel(collection)) {
        guard(() => router.push(editURL(adminRoute, collection)));

        return;
      }

      guard(() => {
        createKeyRef.current += 1;

        go(
          { collection, initialData, key: createKeyRef.current, mode: 'create' },
          parentsFor(options?.from).slice(-MAX_PANEL_PARENTS),
          { nav: options?.from === 'panel' ? 'push' : 'switch' },
        );
      });
    },
    [adminRoute, go, guard, hasPanel, parentsFor, router, targetCollection],
  );

  const close = useCallback(() => {
    if (state.mode === 'closed') return;
    guard(() => go({ mode: 'closed' }));
  }, [go, guard, state.mode]);

  const reset = useCallback(() => go({ mode: 'closed' }), [go]);

  const reloadIn = useCallback(
    (id: number | string, collection: string) => {
      if (!formRef.current?.modified) rerender(String(id), collection);
    },
    [rerender],
  );

  const reload = useCallback(
    (id: number | string) => reloadIn(id, collectionSlug),
    [collectionSlug, reloadIn],
  );

  const switchTo = useCallback<RecordPanelContextValue['switchTo']>(
    (rawId, options) => {
      const id = String(rawId);
      const current = stateRef.current;

      if (current.mode === 'closed') return;

      if (
        options?.from !== undefined &&
        !(current.mode === 'edit' && current.id === String(options.from))
      ) {
        return;
      }

      const { collection } = current;

      navigationRef.current += 1;
      formRef.current = undefined;
      setLastNav('switch');
      setState({ collection, id, mode: 'edit' });
      if (embedded) follow(id, undefined, collection);
      else replaceRecordParam(formatRecordParam(collectionSlug, collection, id));
    },
    [collectionSlug, embedded, follow],
  );

  const expand = useCallback(() => {
    if (state.mode === 'closed') return;
    const url = editURL(adminRoute, state.collection, state.mode === 'edit' ? state.id : undefined);

    guard(() => {
      navigationRef.current += 1;
      formRef.current = undefined;
      setStack([]);
      router.push(url);
    });
  }, [adminRoute, guard, router, state]);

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
      openId: state.mode === 'edit' && state.collection === collectionSlug ? state.id : undefined,
      parent: stack.at(-1),
      recordParam: (id) => formatRecordParam(collectionSlug, collectionSlug, String(id)),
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

  const recordCollection = state.mode === 'closed' ? collectionSlug : state.collection;

  const recordValue = useMemo(
    () =>
      recordCollection === collectionSlug
        ? value
        : scopeToCollection(value, recordCollection, {
            guard: guardIn,
            reload: reloadIn,
            settings: getPanelSettings(getEntityConfig({ collectionSlug: recordCollection })),
          }),
    [collectionSlug, getEntityConfig, guardIn, recordCollection, reloadIn, value],
  );

  return (
    <RecordPanelContext value={value}>
      <RecordScopeContext value={recordValue}>{children}</RecordScopeContext>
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

/**
 * The record panel of the collection view around the caller: `open`, `create`, `close`,
 * `expand` and the open id. Outside a collection view it does nothing.
 */
export function useRecordPanel(): RecordPanelContextValue {
  return use(RecordPanelContext) ?? CLOSED;
}

/**
 * Gives the panel's body the open record's collection: inside it, `useRecordPanel()` speaks for
 * the record on top, so its header, join rows and slots read, open and create records of that
 * collection, and a record of another collection sends the view no events.
 */
export function RecordPanelRecordScope({ children }: { children: ReactNode }) {
  const value = use(RecordScopeContext);

  return value ? <RecordPanelContext value={value}>{children}</RecordPanelContext> : children;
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
