'use client';

import { createContext, use } from 'react';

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

/**
 * Whether `key`, which the panel renders a record under (`edit:<collection>:<id>`, or `create:<n>`
 * for a new one), is the record `id` of `collection`, or a new record when `id` is empty.
 */
export function claimMatches(
  key: string,
  id: number | string | null | undefined,
  collection: string,
): boolean {
  return id === undefined || id === null || id === ''
    ? key.startsWith('create:')
    : key === `edit:${collection}:${id}`;
}
