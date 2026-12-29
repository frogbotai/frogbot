'use client';

import { createContext, type ReactNode, use, useEffect, useMemo, useRef } from 'react';

import type {
  RecordPanelCellEditSlot,
  RecordPanelContextValue,
  RecordPanelEvent,
} from './types.js';

export const RecordPanelContext = createContext<RecordPanelContextValue | undefined>(undefined);

export const CellEditContext = createContext<RecordPanelCellEditSlot | undefined>(undefined);

const NO_CELL_EDIT: RecordPanelCellEditSlot = {
  cellEditPending: () => false,
  setCellEdit: () => undefined,
};

/**
 * The record panel's slot for the view's open cell edit, so the panel's `guard` saves it before
 * leaving. Outside a collection view it holds nothing.
 */
export function useCellEditSlot(): RecordPanelCellEditSlot {
  return use(CellEditContext) ?? NO_CELL_EDIT;
}

export type RecordScope = {
  collection: string;
  scopeFor: (collection: string) => RecordPanelContextValue;
};

export const RecordScopeContext = createContext<RecordScope | undefined>(undefined);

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
  recordParam: String,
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
