'use client';

import { type RefObject, useLayoutEffect, useState } from 'react';

import { splitTabs } from './splitTabs.js';

/**
 * Measures a tab row and returns the indexes of the tabs that fit and those that go into `More`.
 * The row renders every tab once in a hidden measuring strip (`[data-measure-tab]`, then
 * `[data-measure-more]`), so widths are known before anything is hidden, and measures again when
 * the row resizes.
 */
export function useOverflowTabs({
  activeIndex,
  count,
  rowRef,
  stripRef,
}: {
  activeIndex: number;
  count: number;
  rowRef: RefObject<HTMLElement | null>;
  stripRef: RefObject<HTMLElement | null>;
}): { hidden: number[]; shown: number[] } {
  const [split, setSplit] = useState(() => ({
    hidden: [] as number[],
    shown: Array.from({ length: count }, (_, index) => index),
  }));

  useLayoutEffect(() => {
    const row = rowRef.current;
    const strip = stripRef.current;

    if (!row || !strip) return;

    const measure = () => {
      const widths = [...strip.querySelectorAll<HTMLElement>('[data-measure-tab]')].map(
        (tab) => tab.getBoundingClientRect().width,
      );

      const more = strip.querySelector<HTMLElement>('[data-measure-more]');
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const next = splitTabs({
        activeIndex,
        available: row.clientWidth,
        gap,
        moreWidth: more?.getBoundingClientRect().width ?? 0,
        widths,
      });

      setSplit((current) =>
        current.shown.join() === next.shown.join() && current.hidden.join() === next.hidden.join()
          ? current
          : next,
      );
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(row);
    observer.observe(strip);

    return () => observer.disconnect();
  }, [activeIndex, count, rowRef, stripRef]);

  return split;
}
