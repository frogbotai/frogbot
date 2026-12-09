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
  readLinkedRecord,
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
  RecordPanelParent,
  RecordPanelState,
  RecordPanelTitleFocus,
} from './types.js';
import { useLinkedRecord } from './useLinkedRecord.js';
import { isPhone } from './usePhone.js';
import { useSidePanelRecord } from './useSidePanelRecord.js';

export {
  formatRecordParam,
  MAX_PANEL_PARENTS,
  parseRecordParam,
  toggleRecord,
} from './panelNavigation.js';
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

type RecordScope = {
  collection: string;
  scopeFor: (collection: string) => RecordPanelContextValue;
};

const RecordScopeContext = createContext<RecordScope | undefined>(undefined);

const LEAVE_MODAL = 'fb-record-panel-leave';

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
  const linked = readLinkedRecord({
    collectionSlug,
    embedded,
    getEntityConfig,
    isCollection: (slug) => config.collections.some((collection) => collection.slug === slug),
    recordParam,
  });

  const [state, setState] = useState<RecordPanelState>(() =>
    enabled && linked && !linked.withoutPanel
      ? { collection: linked.collection, id: linked.id, mode: 'edit' }
      : { mode: 'closed' },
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

  const jump = useCallback((next: RecordPanelState) => {
    const was = stateRef.current.mode;
    navigationRef.current += 1;
    formRef.current = undefined;
    setLastNav('switch');
    setStack([]);
    setState(next);
    stateRef.current = next;

    if (next.mode === 'closed' && was !== 'closed') {
      for (const listener of listenersRef.current) listener({ mode: was, type: 'closed' });
    }
  }, []);

  const go = useCallback(
    (
      next: RecordPanelState,
      parents: RecordPanelParent[] = [],
      { label, nav = 'switch' }: { label?: string; nav?: RecordPanelNav } = {},
    ) => {
      const was = stateRef.current.mode;
      navigationRef.current += 1;
      formRef.current = undefined;
      setLastNav(nav);
      setStack(parents);
      setState(next);
      stateRef.current = next;

      if (!embedded) {
        replaceRecordParam(
          next.mode === 'edit'
            ? formatRecordParam(collectionSlug, next.collection, next.id)
            : undefined,
          {
            keep: next.mode === 'create',
            push: next.mode !== 'closed' && stateRef.current.mode === 'closed' && isPhone(),
          },
        );
      } else if (next.mode === 'closed') onCloseRef.current?.();
      else if (next.mode === 'edit') follow(next.id, label, next.collection);

      if (next.mode === 'closed' && was !== 'closed') {
        for (const listener of listenersRef.current) listener({ mode: was, type: 'closed' });
      }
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

  const askToLeave = useCallback(
    (action: () => void, id: string | undefined, collection: string) => {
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

  useLinkedRecord({
    adminRoute,
    askToLeave,
    close: () => go({ mode: 'closed' }),
    collectionSlug,
    embedded,
    enabled,
    formRef,
    jump,
    linked,
    record,
    recordParam,
    stateRef,
  });

  const guardIn = useCallback(
    (action: () => void, record: number | string | undefined, collection: string) => {
      const id = record === undefined ? undefined : String(record);
      const current = stateRef.current;
      const isOpen =
        id === undefined ||
        (current.mode === 'edit' && current.id === id && current.collection === collection);

      const form = formRef.current;

      if (!form?.modified || !isOpen) {
        action();

        return;
      }

      if (form.autosave && form.flush) {
        const ask = () => askToLeave(action, id, collection);

        void form.flush().then((saved) => (saved ? action() : ask()), ask);

        return;
      }

      askToLeave(action, id, collection);
    },
    [askToLeave],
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

  const recordScope = useMemo<RecordScope>(
    () => ({
      collection: recordCollection,
      scopeFor: (collection) =>
        collection === collectionSlug
          ? value
          : scopeToCollection(value, collection, {
              guard: guardIn,
              reload: reloadIn,
              settings: getPanelSettings(getEntityConfig({ collectionSlug: collection })),
            }),
    }),
    [collectionSlug, getEntityConfig, guardIn, recordCollection, reloadIn, value],
  );

  return (
    <RecordPanelContext value={value}>
      <RecordScopeContext value={recordScope}>{children}</RecordScopeContext>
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
 * Gives the panel's body its record's collection: inside it, `useRecordPanel()` speaks for that
 * record, so its header, join rows and slots read, open and create records of that collection,
 * and a record of another collection sends the view no events. `collection` is the collection of
 * the record the body renders, which lags the record on top while the next one loads; it
 * defaults to the record on top.
 */
export function RecordPanelRecordScope({
  children,
  collection,
}: {
  children: ReactNode;
  collection?: string;
}) {
  const scope = use(RecordScopeContext);
  const target = collection ?? scope?.collection;
  const value = useMemo(
    () => (scope && target !== undefined ? scope.scopeFor(target) : undefined),
    [scope, target],
  );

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
