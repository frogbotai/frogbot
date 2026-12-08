'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import { isNavigationWaiting, pendingSaves } from './saveRecord.js';

/** A save shows "Saving…" only once it has lasted this long; fast saves show nothing. */
export const SAVE_STATUS_DELAY = 1000;
/** How long "Saved" stays after a slow save lands. */
export const SAVE_STATUS_DONE = 1500;

const subscribe = (listener: () => void) => pendingSaves.subscribe(listener);
const getCount = () => pendingSaves.pending();
const getWaiting = () => isNavigationWaiting();
const getServerValue = () => 0;
const getServerWaiting = () => false;

/**
 * The page's save status and leave guard. While any view save is pending, closing or reloading
 * the tab asks the browser's "Leave site?" question; with nothing pending there is no listener, so
 * the back-forward cache keeps working. A small pill at the bottom left says "Saving…" when a save
 * lasts over a second or a click waits for saves before leaving the page, then "Saved".
 */
export function SaveStatus() {
  const count = useSyncExternalStore(subscribe, getCount, getServerValue);
  const waiting = useSyncExternalStore(subscribe, getWaiting, getServerWaiting);
  const [slow, setSlow] = useState(false);
  const [saved, setSaved] = useState(false);
  const pending = count > 0;

  useEffect(() => {
    if (!pending) return undefined;

    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };

    const timer = window.setTimeout(() => setSlow(true), SAVE_STATUS_DELAY);

    window.addEventListener('beforeunload', guard);
    setSaved(false);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', guard);
    };
  }, [pending]);

  useEffect(() => {
    if (pending || !slow) return undefined;

    setSlow(false);
    setSaved(true);

    const timer = window.setTimeout(() => setSaved(false), SAVE_STATUS_DONE);

    return () => window.clearTimeout(timer);
  }, [pending, slow]);

  const label = pending && (slow || waiting) ? 'Saving…' : saved ? 'Saved' : undefined;

  return (
    <div aria-live="polite" className="fb-save-status" role="status">
      {label ? <span className="fb-save-status__pill">{label}</span> : null}
    </div>
  );
}
