'use client';

import { type DragMoveEvent, type DropAnimationFunction, PointerSensor } from '@dnd-kit/core';
import { type RefObject, useEffect, useRef } from 'react';

import { boardPointer } from './useBoard.js';

/** Below this width the board shows one column per screen. */
export const BOARD_PHONE_QUERY = '(max-width: 639px)';

/** Edge scrolling: the share of a side that scrolls, capped at `max` px, and px per tick at the very edge. */
export const BOARD_EDGE_SCROLL = { acceleration: 12, interval: 8, max: 100, x: 0.12, y: 0.15 };

type Box = { bottom: number; left: number; right: number; top: number };

/**
 * How far to scroll a box on one tick with the pointer at `at`: negative toward the start, positive
 * toward the end, 0 outside the edge zones. The zone is `share` of the box's size, at most 100px,
 * and the speed grows from 1px at the zone's inner side to `acceleration` px at the edge.
 */
export function edgeScrollStep({
  at,
  end,
  share,
  start,
}: {
  at: number;
  end: number;
  share: number;
  start: number;
}): number {
  if (at < start || at > end || share <= 0) return 0;
  const zone = Math.min((end - start) * share, BOARD_EDGE_SCROLL.max);
  const speed = (depth: number) =>
    Math.max(1, Math.round(BOARD_EDGE_SCROLL.acceleration * (depth / zone)));

  if (at < start + zone) return -speed(start + zone - at);
  if (at > end - zone) return speed(at - (end - zone));

  return 0;
}

const within = (box: Box, x: number, y: number) =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

const SETTLE_MS = 180;
const SETTLE_EASING = 'cubic-bezier(.2,.8,.2,1)';
const LIFT = 'rotate(1.5deg) scale(1.02)';

/** Mouse and pen drags; touch goes to the long-press `TouchSensor` so a swipe still scrolls. */
export class MousePointerSensor extends PointerSensor {
  static override activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: (...args: Parameters<(typeof PointerSensor.activators)[number]['handler']>) =>
        args[0].nativeEvent.pointerType !== 'touch' && PointerSensor.activators[0].handler(...args),
    },
  ];
}

const onScreen = (rect: Box) =>
  rect.bottom > 0 &&
  rect.right > 0 &&
  rect.top < window.innerHeight &&
  rect.left < window.innerWidth;

/**
 * Flies the lifted card to where its card now sits (its new slot after a drop, its old one after
 * Esc or a refused drop) and straightens it on the way. Skipped when that spot is off-screen.
 */
export const settleDrop: DropAnimationFunction = ({ active, dragOverlay, transform }) => {
  if (!onScreen(active.rect)) return;

  const x = transform.x + active.rect.left - dragOverlay.rect.left;
  const y = transform.y + active.rect.top - dragOverlay.rect.top;
  const lifted = dragOverlay.node.firstElementChild;
  const options = { duration: SETTLE_MS, easing: SETTLE_EASING, fill: 'forwards' as const };
  const opacity = active.node.style.opacity;

  active.node.style.opacity = '0';
  dragOverlay.node.style.pointerEvents = 'none';
  lifted?.animate([{ transform: LIFT }, { transform: 'none' }], options);

  const flight = dragOverlay.node.animate(
    [
      { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` },
      { transform: `translate3d(${x}px, ${y}px, 0)` },
    ],
    options,
  );

  return new Promise<void>((resolve) => {
    flight.onfinish = () => {
      active.node.style.opacity = opacity;
      resolve();
    };
  });
};

const FLIP_EDGE = 40;
const FLIP_MS = 500;
const FLIP_AGAIN_MS = 1000;

/**
 * dnd-kit's drag delta grows by however far the board scrolled sideways since the drag started,
 * so the pointer here takes that scroll back off.
 *
 * Scrolls while a dragged card is held near an edge: the column under it near its top or bottom,
 * the board near its sides. On a phone (`flip`) the sides instead snap the board one column on,
 * after the card has rested in the 40px at either side of the screen for half a second.
 */
export function useDragEdges(boardRef: RefObject<HTMLElement | null>, onScrolled: () => void) {
  const point = useRef<{ x: number; y: number } | undefined>(undefined);
  const ticker = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const side = useRef(0);
  const flipper = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onScrolled);
  const phone = useRef(false);
  const startScroll = useRef<number | undefined>(undefined);

  useEffect(() => {
    latest.current = onScrolled;
  });

  const stopFlip = () => {
    clearTimeout(flipper.current);
    flipper.current = undefined;
    side.current = 0;
  };

  const stop = () => {
    clearInterval(ticker.current);
    ticker.current = undefined;
    point.current = undefined;
    startScroll.current = undefined;
    stopFlip();
  };

  useEffect(() => stop, []);

  const tick = () => {
    const flip = phone.current;
    const board = boardRef.current;
    const at = point.current;
    if (!board || !at) return;
    let scrolled = false;

    for (const scroller of board.querySelectorAll<HTMLElement>('.frog-board__column-scroll')) {
      const box = scroller.getBoundingClientRect();
      if (!within(box, at.x, at.y)) continue;
      const step = edgeScrollStep({
        at: at.y,
        end: box.bottom,
        share: BOARD_EDGE_SCROLL.y,
        start: box.top,
      });

      if (!step) continue;
      const before = scroller.scrollTop;
      scroller.scrollTop += step;
      scrolled ||= scroller.scrollTop !== before;
    }

    if (scrolled) latest.current();
    if (flip) return;
    const box = board.getBoundingClientRect();
    const step = within(box, at.x, at.y)
      ? edgeScrollStep({ at: at.x, end: box.right, share: BOARD_EDGE_SCROLL.x, start: box.left })
      : 0;

    if (step) board.scrollLeft += step;
  };

  const flipTo = (next: number) => {
    if (next === side.current) return;
    stopFlip();
    side.current = next;
    if (!next) return;

    const flip = () => {
      const board = boardRef.current;
      const column = board?.querySelector<HTMLElement>(
        '.frog-board__column:not(.frog-board__column--collapsed)',
      );

      if (board && column) {
        const gap = parseFloat(getComputedStyle(board).columnGap) || 0;

        board.scrollBy({ behavior: 'smooth', left: next * (column.offsetWidth + gap) });
      }

      flipper.current = setTimeout(flip, FLIP_AGAIN_MS);
    };

    flipper.current = setTimeout(flip, FLIP_MS);
  };

  const move = (event: Pick<DragMoveEvent, 'activatorEvent' | 'delta'>, flip: boolean) => {
    const scrollLeft = boardRef.current?.scrollLeft ?? 0;
    const at = boardPointer(event);

    startScroll.current ??= scrollLeft;
    point.current = at && { x: at.x - (scrollLeft - startScroll.current), y: at.y };
    phone.current = flip;
    ticker.current ??= setInterval(() => tick(), BOARD_EDGE_SCROLL.interval);
    if (!flip) return;
    const x = point.current?.x;

    flipTo(x === undefined ? 0 : x < FLIP_EDGE ? -1 : x > window.innerWidth - FLIP_EDGE ? 1 : 0);
  };

  return { move, stop };
}
