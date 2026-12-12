'use client';

import { useSyncExternalStore } from 'react';

import { clampSidePanelWidth } from '../components/side-panel-resize.js';

/** The open desktop sidebar's width bounds and default, in px. */
export const NAV_WIDTH = { default: 272, max: 400, min: 240 } as const;

/** The page width, in px, the sidebar leaves free when the window is wide enough. */
export const NAV_PAGE_MIN_WIDTH = 920;

/**
 * The widest the open sidebar may be in a window `viewport` px wide: 400px, less whatever would
 * leave the page under 920px, but never under 240px.
 */
export function maxNavWidth(viewport: number): number {
  return Math.max(NAV_WIDTH.min, Math.min(NAV_WIDTH.max, viewport - NAV_PAGE_MIN_WIDTH));
}

/** A saved width as one the sidebar can use, or `undefined` when nothing valid was saved. */
export function readNavWidth(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;

  return clampSidePanelWidth(value, NAV_WIDTH);
}

/** The width the open sidebar shows: the chosen one, or the default, narrowed to fit the window. */
export function shownNavWidth(chosen: number | undefined, viewport: number): number {
  return Math.min(chosen ?? NAV_WIDTH.default, maxNavWidth(viewport));
}

const subscribe = (callback: () => void) => {
  window.addEventListener('resize', callback);

  return () => window.removeEventListener('resize', callback);
};

/** The window's width in px; on the server, unbounded. */
export function useViewportWidth(): number {
  return useSyncExternalStore(
    subscribe,
    () => window.innerWidth,
    () => Number.POSITIVE_INFINITY,
  );
}
