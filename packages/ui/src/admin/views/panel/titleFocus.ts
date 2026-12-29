'use client';

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** How the title takes focus: with its text selected, and with keys typed before it mounted. */
export type TitleFocusClaim = { select: boolean; text: string };

/** A pending request for the panel's title to take focus, which the title claims once. */
export type TitleFocus = {
  /** Takes the request when it is for the record `id`, or for a new record when `id` is empty. */
  claim: (id: number | string | null | undefined) => TitleFocusClaim | undefined;
  /** Changes with each request, so a title that is already mounted claims it. */
  tick: number;
};

export const TitleFocusContext = createContext<TitleFocus>({ claim: () => undefined, tick: 0 });

export function useTitleFocus(): TitleFocus {
  return use(TitleFocusContext);
}

function claimMatches(
  key: string,
  id: number | string | null | undefined,
  collection: string,
): boolean {
  return id === undefined || id === null || id === ''
    ? key.startsWith('create:')
    : key === `edit:${collection}:${id}`;
}

/** Requests for the panel's title to take focus, claimed by the record that matches them. */
export function useTitleFocusRequests(recordKey: string, mode: string, collection: string) {
  const ref = useRef<{ key: string; select: boolean; text: string }>(undefined);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (mode === 'create') ref.current = { key: recordKey, select: false, text: '' };
  }, [mode, recordKey]);

  const request = useCallback((key: string, select: boolean) => {
    ref.current = { key, select, text: '' };
    setTick((last) => last + 1);
  }, []);

  const value = useMemo<TitleFocus>(
    () => ({
      claim: (id) => {
        const pending = ref.current;
        if (!pending || !claimMatches(pending.key, id, collection)) return;
        ref.current = undefined;

        return { select: pending.select, text: pending.text };
      },
      tick,
    }),
    [collection, tick],
  );

  return { pending: ref, request, value };
}
