'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';

/** What the view menu can do to a timeline's bands. */
export type TimelineBandControls = { collapseAll: () => void; expandAll: () => void };

const controls = new Map<string, TimelineBandControls>();
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/** The key a timeline view's band controls go by. */
export function getBandControlsKey(collectionSlug: string, viewSlug: string): string {
  return `${collectionSlug}:${viewSlug}`;
}

/**
 * Offers a grouped timeline's "Collapse all" and "Expand all" to its view menu, which renders
 * apart from the timeline. Pass `undefined` while the timeline has no bands to fold.
 */
export function useProvideBandControls(key: string, value: TimelineBandControls | undefined) {
  const latest = useRef(value);
  const offered = Boolean(value);

  latest.current = value;

  useEffect(() => {
    if (!offered) return;
    const entry: TimelineBandControls = {
      collapseAll: () => latest.current?.collapseAll(),
      expandAll: () => latest.current?.expandAll(),
    };

    controls.set(key, entry);
    notify();

    return () => {
      if (controls.get(key) === entry) controls.delete(key);
      notify();
    };
  }, [key, offered]);
}

/** The band controls a timeline view offers, or undefined when it has no bands to fold. */
export function useBandControls(key: string): TimelineBandControls | undefined {
  return useSyncExternalStore(
    subscribe,
    () => controls.get(key),
    () => undefined,
  );
}
