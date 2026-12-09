'use client';

import { useMemo, useRef, useState } from 'react';

import { usePendingOverrides } from '../hooks/use-pending-overrides.js';
import {
  moveTimelineItem,
  resizeTimelineItem,
  type TimelineChange,
  type TimelineDateOnly,
  type TimelineEdge,
  type TimelineItem,
} from './core.js';

/** What a pointer is doing to a bar: moving it, or dragging one of its edges, by `days`. */
export type TimelineDrag = { days: number; id: string; kind: 'move' | TimelineEdge };

export type UseTimelineProps<T extends TimelineItem> = {
  canEdit?: (item: T) => boolean;
  dateOnly?: TimelineDateOnly;
  items: T[];
  onMove?: (change: TimelineChange<T>) => Promise<void> | void;
  onResize?: (change: TimelineChange<T>) => Promise<void> | void;
  timeZone: string;
};

const MOUSE_THRESHOLD = 4;
const TOUCH_THRESHOLD = 8;
const DRAGGING = 'frog-timeline__bar--dragging';

const PHONE_QUERY = '(max-width: 767px)';

/**
 * Drag state for a timeline. A press on a bar becomes a drag after 4px, or 8px for a touch, which
 * on a phone never drags so a swipe scrolls; each whole day of travel shifts the preview, and a
 * move inside the same day changes nothing, so it renders nothing: the pressed `bar` element gets
 * its dragging class straight on the DOM. Release saves through `onMove` or `onResize`. The bar
 * keeps its new dates until its own save settles, whatever refetches land meanwhile, and goes back
 * if the save fails.
 */
export function useTimeline<T extends TimelineItem>({
  canEdit = () => true,
  dateOnly = {},
  items,
  onMove,
  onResize,
  timeZone,
}: UseTimelineProps<T>) {
  const { overrides, run } = usePendingOverrides<T, Pick<TimelineItem, 'end' | 'start'>>({
    getId: (item) => item.id,
    items,
    matches: (item, value) => item.start === value.start && item.end === value.end,
  });

  const [drag, setDrag] = useState<TimelineDrag | null>(null);
  const dragged = useRef(false);

  const rest = useMemo(
    () =>
      items.map((item) => {
        const override = overrides[item.id];

        return override ? { ...item, ...override } : item;
      }),
    [items, overrides],
  );

  const preview = (current: T, next: TimelineDrag | null): T => {
    if (!next || next.id !== current.id || next.days === 0) return current;
    const change =
      next.kind === 'move'
        ? moveTimelineItem(current, next.days, timeZone, dateOnly)
        : resizeTimelineItem(current, next.kind, next.days, timeZone, dateOnly);

    return { ...current, end: change.end, start: change.start };
  };

  const shown = rest.map((item) => preview(item, drag));

  const commit = async (item: T, next: TimelineDrag) => {
    const override = overrides[item.id];
    const current = override ? { ...item, ...override } : item;
    const change =
      next.kind === 'move'
        ? moveTimelineItem(current, next.days, timeZone, dateOnly)
        : resizeTimelineItem(current, next.kind, next.days, timeZone, dateOnly);

    if (change.start === current.start && change.end === current.end) return;

    const save = next.kind === 'move' ? onMove : onResize;

    await run(item.id, { end: change.end, start: change.start }, () =>
      save?.({ ...change, item: current }),
    );
  };

  const begin = (
    item: T,
    kind: TimelineDrag['kind'],
    pointer: { button: number; clientX: number; pointerType?: string },
    dayWidth: number,
    bar?: Element | null,
  ) => {
    dragged.current = false;
    if (pointer.button !== 0 || !canEdit(item) || dayWidth <= 0) return;
    const touch = pointer.pointerType === 'touch';

    if (touch && window.matchMedia(PHONE_QUERY).matches) return;
    const threshold = touch ? TOUCH_THRESHOLD : MOUSE_THRESHOLD;
    const startX = pointer.clientX;
    let latest: TimelineDrag = { days: 0, id: item.id, kind };

    const stop = () => {
      bar?.classList.remove(DRAGGING);
      setDrag(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', cancel);
    };

    const move = (event: PointerEvent) => {
      const distance = event.clientX - startX;
      if (!dragged.current && Math.abs(distance) < threshold) return;

      if (!dragged.current) {
        dragged.current = true;
        bar?.classList.add(DRAGGING);
      }

      const days = Math.round(distance / dayWidth);

      if (latest.days === days) return;
      latest = { days, id: item.id, kind };
      setDrag(latest);
    };

    const finish = () => {
      const next = latest;
      stop();
      if (next.days !== 0) void commit(item, next);
    };

    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') stop();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', cancel);
  };

  return {
    begin,
    drag,
    wasDragged: () => dragged.current,
    items: shown,
    rest,
  };
}
