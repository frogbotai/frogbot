'use client';

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { stepScroll, type TimelineViewport } from './window.js';

const UNMEASURED: TimelineViewport = { height: 0, label: 0, left: 0, top: 0, width: 0 };

/**
 * The scroll box's size and scroll position in `SCROLL_STEP` steps, read once per frame while it
 * scrolls or resizes, so a scroll inside one step renders nothing. `onScroll` runs on every scroll,
 * such as closing a hover card. The band column is measured where its first track starts, read again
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
 * The space the page keeps below an element: each ancestor's bottom padding and border, each
 * element's bottom margin, and the boxes after it in a parent that stacks them vertically. It
 * reads styles, not the element's own height, so filling the screen never feeds back into it.
 */
export function spaceBelow(element: HTMLElement): number {
  const px = (value: string) => Number.parseFloat(value) || 0;
  let total = 0;

  for (let node = element; node.parentElement; node = node.parentElement) {
    const parent = node.parentElement;
    const outer = getComputedStyle(parent);
    const stacked =
      outer.display === 'block' ||
      outer.display === 'flow-root' ||
      (outer.display.includes('flex') && outer.flexDirection.startsWith('column'));

    total += px(getComputedStyle(node).marginBottom);

    if (stacked) {
      for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
        const style = getComputedStyle(next);

        if (style.position === 'absolute' || style.position === 'fixed') continue;
        total += (next as HTMLElement).offsetHeight + px(style.marginTop) + px(style.marginBottom);
      }
    }

    if (parent === document.documentElement) break;
    total += px(outer.paddingBottom) + px(outer.borderBottomWidth);
  }

  return Math.round(total);
}

/**
 * Keeps `--frog-timeline-top` on the scroll box at its distance from the top of the page, and
 * `--frog-timeline-below` at the space the page keeps below it, so a phone's timeline can fill the
 * screen and the page itself doesn't scroll. They are read after every render, so a notice
 * or banner that appears around the timeline is followed.
 */
export function useFillHeight(scroller: RefObject<HTMLElement | null>): void {
  const measure = useCallback(() => {
    const element = scroller.current;

    if (!element) return;
    const top = `${Math.round(element.getBoundingClientRect().top + window.scrollY)}px`;
    const below = `${spaceBelow(element)}px`;

    if (element.style.getPropertyValue('--frog-timeline-top') !== top) {
      element.style.setProperty('--frog-timeline-top', top);
    }

    if (element.style.getPropertyValue('--frog-timeline-below') !== below) {
      element.style.setProperty('--frog-timeline-below', below);
    }
  }, [scroller]);

  useLayoutEffect(measure);

  useEffect(() => {
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, [measure]);
}
