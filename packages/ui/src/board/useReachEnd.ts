'use client';

import { useEffect, useRef } from 'react';

/**
 * Asks for a column's next page once each time its last card comes into view, and holds the ask
 * while the column is busy. A page that failed leaves the same last card, so only a new scroll
 * asks for it again.
 */
export function useReachEnd({
  atEnd,
  lastId,
  onReachEnd,
  ready,
  scrolling,
}: {
  atEnd: boolean;
  lastId: string;
  onReachEnd?: () => void;
  /** Nothing is loading in the column. */
  ready: boolean;
  scrolling: boolean;
}) {
  const asked = useRef<string | undefined>(undefined);
  const settled = useRef(false);

  const ask = () => {
    if (!atEnd || !ready) return;

    asked.current = lastId;
    settled.current = false;
    onReachEnd?.();
  };

  useEffect(() => {
    if (!atEnd) asked.current = undefined;
    if (asked.current !== lastId) ask();
  }, [atEnd, lastId, ready]);

  useEffect(() => {
    if (ready) return undefined;

    return () => {
      settled.current = true;
    };
  }, [ready]);

  useEffect(() => {
    if (scrolling && settled.current) ask();
  }, [scrolling]);
}
