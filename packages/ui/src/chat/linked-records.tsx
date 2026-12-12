'use client';

import {
  createContext,
  type ReactNode,
  use,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import type { SourceRecord } from './source-part.js';

type LinkedRecordStore = {
  add: (key: string) => () => void;
  subscribe: (listener: () => void) => () => void;
  keys: () => ReadonlySet<string>;
};

const NONE: ReadonlySet<string> = new Set();

const MessageContext = createContext<LinkedRecordStore | undefined>(undefined);

const AnswerContext = createContext<LinkedRecordStore | undefined>(undefined);

/** A record's key for matching a link to a source: its collection and its id as text. */
export function linkedRecordKey({ collection, id }: SourceRecord): string {
  return JSON.stringify([collection, String(id)]);
}

function createStore(): LinkedRecordStore {
  const counts = new Map<string, number>();
  const listeners = new Set<() => void>();
  let keys: ReadonlySet<string> = NONE;

  const changed = () => {
    keys = new Set(counts.keys());
    listeners.forEach((listener) => listener());
  };

  return {
    add(key) {
      const count = counts.get(key) ?? 0;

      counts.set(key, count + 1);

      if (count === 0) changed();

      return () => {
        const left = (counts.get(key) ?? 1) - 1;

        if (left > 0) {
          counts.set(key, left);

          return;
        }

        counts.delete(key);
        changed();
      };
    },
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    keys: () => keys,
  };
}

/**
 * One message's records its answer links to, so its `SourceList` leaves out the chips the text
 * already links. Wrap a message's parts and its `SourceList` in it; without it, every source shows.
 */
export function LinkedRecords({ children }: { children: ReactNode }) {
  const [store] = useState(createStore);

  return <MessageContext value={store}>{children}</MessageContext>;
}

/** Counts the links inside for the message's `LinkedRecords`: answer text, not thinking or tools. */
export function AnswerLinks({ children }: { children: ReactNode }) {
  return <AnswerContext value={use(MessageContext)}>{children}</AnswerContext>;
}

/** Notes a rendered link to `record` while it shows, inside `AnswerLinks`. */
export function useLinkedRecord(record: SourceRecord | undefined) {
  const store = use(AnswerContext);
  const key = record ? linkedRecordKey(record) : undefined;

  useLayoutEffect(() => (store && key ? store.add(key) : undefined), [store, key]);
}

/** The keys of the records the message's answer links to right now. */
export function useLinkedRecordKeys(): ReadonlySet<string> {
  const store = use(MessageContext);

  return useSyncExternalStore(store?.subscribe ?? noSubscribe, store?.keys ?? noKeys, noKeys);
}

function noSubscribe() {
  return () => undefined;
}

function noKeys() {
  return NONE;
}
