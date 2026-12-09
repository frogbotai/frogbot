'use client';

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { stepScroll, type TimelineViewport } from './window.js';

const UNMEASURED: TimelineViewport = { height: 0, label: 0, left: 0, top: 0, width: 0 };

/**
 * The scroll box's size and scroll position in 100px steps, read once per frame while it scrolls
 * or resizes, so a scroll inside one step renders nothing. `onScroll` runs on every scroll, such
 * as closing a hover card. The band column is measured where its first track starts, read again
 * when `labelWidth` changes.
 */
export function useTimelineViewport(
  scroller: RefObject<HTMLElement | null>,
  labelWidth: number,
  onScroll?: () => void,
): TimelineViewport {
  const [viewport, setViewport] = useState(UNMEASURED);
  const scrolled = useRef(onScroll);

  scrolled.current = onScroll;

  useEffect(() => {
    const element = scroller.current;

    if (!element) return;
    let frame = 0;

    const read = () => {
      frame = 0;
      const track = element.querySelector<HTMLElement>('.frog-timeline__track');
      const next = {
        height: element.clientHeight,
        label: track?.offsetLeft ?? 0,
        left: stepScroll(element.scrollLeft),
        top: stepScroll(element.scrollTop),
        width: element.clientWidth,
      };

      setViewport((current) =>
        current.height === next.height &&
        current.label === next.label &&
        current.left === next.left &&
        current.top === next.top &&
        current.width === next.width
          ? current
          : next,
      );
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(read);
    };

    const handleScroll = () => {
      scrolled.current?.();
      schedule();
    };

    read();
    element.addEventListener('scroll', handleScroll, { passive: true });

    const observer = new ResizeObserver(schedule);

    observer.observe(element);

    return () => {
      window.cancelAnimationFrame(frame);
      element.removeEventListener('scroll', handleScroll);
      observer.disconnect();
    };
  }, [labelWidth, scroller]);

  return viewport;
}

/**
 * Keeps `--frog-timeline-top` on the scroll box at its distance from the top of the page, so a
 * phone's timeline can fill the screen below it and the page itself doesn't scroll (314). It is
 * read after every render, so a notice or banner that appears above the timeline is followed.
 */
export function useFillHeight(scroller: RefObject<HTMLElement | null>): void {
  const measure = useCallback(() => {
    const element = scroller.current;

    if (!element) return;
    const top = `${Math.round(element.getBoundingClientRect().top + window.scrollY)}px`;

    if (element.style.getPropertyValue('--frog-timeline-top') !== top) {
      element.style.setProperty('--frog-timeline-top', top);
    }
  }, [scroller]);

  useLayoutEffect(measure);

  useEffect(() => {
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, [measure]);
}
