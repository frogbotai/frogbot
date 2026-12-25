'use client';

import type { KeyboardEvent, UIEvent } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import { hourPx, initialScrollTop, stepZoom } from './core/layout/scroll.js';
import { useSize } from './useSize.js';

const MAX_SCROLL_TRIES = 30;

/**
 * How tall an hour is and which time is at the top of the week and day grid: it opens each range
 * near now or the first event, zooms with ⇧⌘. / ⇧⌘, / ⇧⌘0, and keeps its place when the hours or
 * the all-day row above it change height.
 */
export function useTimeGridScroll({
  allDayPx,
  dragging,
  fetching,
  hourHeight,
  onZoomChange,
  opening,
  openingMinutes,
  workStart,
  zoom: givenZoom,
}: {
  allDayPx: number;
  dragging: boolean;
  /**
   * Events are loading. The grid opens again once, when a range's first events show, unless the
   * person has scrolled or pressed it by then.
   */
  fetching: boolean;
  hourHeight?: number;
  onZoomChange?: (zoom: number) => void;
  /** Names the shown range and mode; the grid opens again when it changes. */
  opening: string;
  /** Minutes since midnight that decide where the grid opens; `null` when today isn't shown. */
  openingMinutes: () => { firstEventMinutes?: number; nowMinutes: number | null };
  workStart?: number;
  zoom?: number;
}) {
  const scroll = useSize('height', 0);
  const [ownZoom, setOwnZoom] = useState(0);
  const zoom = givenZoom ?? ownZoom;
  const hour = hourPx({ availableHeight: scroll.size, hourHeight, zoom });
  const topMinute = useRef<number | null>(null);
  const shownHour = useRef(hour);
  const firstLoad = useRef<{ key: string; settled: boolean } | null>(null);
  const ownTop = useRef(0);
  const allDayRow = useRef<HTMLDivElement>(null);
  const drawnAllDayPx = useRef<number | null>(null);

  const scrollTo = (node: HTMLElement, top: number) => {
    node.scrollTop = top;
    ownTop.current = node.scrollTop;
  };

  const settle = () => {
    firstLoad.current = { key: opening, settled: true };
  };

  useLayoutEffect(() => {
    const drawn = allDayRow.current?.getBoundingClientRect().height ?? 0;
    const change = drawnAllDayPx.current === null ? 0 : drawn - drawnAllDayPx.current;
    const node = scroll.ref.current;

    drawnAllDayPx.current = drawn;

    if (change && node && !dragging) scrollTo(node, node.scrollTop + change);
  }, [allDayPx, dragging, scroll.ref]);

  const openScroll = () => {
    if (dragging) return;
    let tries = 0;
    let frame = 0;

    const open = () => {
      const node = scroll.ref.current;

      if (!node) return;

      if (node.clientHeight === 0 && tries++ < MAX_SCROLL_TRIES) {
        frame = requestAnimationFrame(open);

        return;
      }

      const px = hourPx({ availableHeight: node.clientHeight, hourHeight, zoom });
      const target = initialScrollTop({
        ...openingMinutes(),
        hourPx: px,
        visibleHeight: node.clientHeight,
        workStart,
      });

      scrollTo(node, target);
      topMinute.current = (target / px) * 60;
    };

    open();

    return () => cancelAnimationFrame(frame);
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps -- reopens only when the date or mode changes, never after a save or a drag
  useLayoutEffect(openScroll, [opening]);

  useLayoutEffect(() => {
    const seen = firstLoad.current?.key === opening ? firstLoad.current : null;

    if (seen?.settled) return;

    if (fetching) {
      firstLoad.current = { key: opening, settled: false };

      return;
    }

    if (!seen) return;

    settle();

    return openScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reopens once, when a range's first load ends
  }, [fetching, opening]);

  useLayoutEffect(() => {
    const node = scroll.ref.current;

    if (node && topMinute.current !== null && shownHour.current !== hour) {
      scrollTo(node, (topMinute.current / 60) * hour);
    }

    shownHour.current = hour;
  }, [hour, scroll.ref]);

  const zoomBy = (direction: -1 | 0 | 1) => {
    const next = stepZoom(zoom, direction, { availableHeight: scroll.size, hourHeight });

    if (next === zoom) return;

    setOwnZoom(next);
    onZoomChange?.(next);
  };

  const onKeyDown = (keyboard: KeyboardEvent) => {
    if (!keyboard.shiftKey || !(keyboard.metaKey || keyboard.ctrlKey)) return;

    const direction = { Comma: -1, Digit0: 0, Period: 1 }[keyboard.code] as -1 | 0 | 1 | undefined;

    if (direction === undefined) return;

    keyboard.preventDefault();
    zoomBy(direction);
  };

  const onScroll = ({ currentTarget: { scrollTop } }: UIEvent<HTMLElement>) => {
    topMinute.current = (scrollTop / hour) * 60;
    if (Math.abs(scrollTop - ownTop.current) > 1) settle();
  };

  return { allDayRow, hour, onKeyDown, onScroll, scroll, settle };
}
