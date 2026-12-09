'use client';

import { type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';

import { useEdgeAutoScroll } from '../calendar/useEdgeAutoScroll.js';
import type { TimelineDateOnly, TimelineMode, TimelineRange } from './core.js';
import { createSpan, createTimelineRange, type TimelineCreateRange } from './create.js';
import { ROW_HEIGHT, TRACK_PADDING, visibleTrack } from './trackGeometry.js';

/** A create in progress on one band: the hovered day, or the days a press has drawn so far. */
export type TimelineCreateDraft = {
  band: string;
  first: number;
  /** True once the press has moved past the threshold and is drawing a range. */
  drawing: boolean;
  last: number;
  /** The bar row under the pointer, where the outline is drawn. */
  row: number;
};

const MOUSE_THRESHOLD = 4;
const TOUCH_THRESHOLD = 8;

const HOVER_MODES: TimelineMode[] = ['day', 'week'];

/**
 * Click-and-drag create on empty track space. Hovering at day or week shows the mode's default
 * length under the pointer; a click creates that length, a drag draws whole days, and Escape
 * cancels. A touch never draws: a tap creates and a swipe scrolls. Without `onCreate` it does
 * nothing. `press` returns false when the press wasn't on empty track; `placeholderRow` is the
 * row the last create was pressed on, where its placeholder sits while the form is open.
 */
export function useTimelineCreate({
  busy = false,
  dateOnly,
  dayWidth,
  mode,
  onCreate,
  range,
  scroller,
}: {
  /** A bar is being dragged, so the track shows no create cue. */
  busy?: boolean;
  dateOnly?: TimelineDateOnly;
  dayWidth: number;
  mode: TimelineMode;
  onCreate?: (range: TimelineCreateRange, band: string) => void;
  range: TimelineRange;
  scroller: RefObject<HTMLElement | null>;
}) {
  const [draft, setDraft] = useState<TimelineCreateDraft | null>(null);
  const pressing = useRef(false);
  const busyNow = useRef(busy);
  const busyAtPress = useRef(false);

  busyNow.current = busy;

  useEffect(() => {
    const note = () => {
      busyAtPress.current = busyNow.current;
    };

    window.addEventListener('pointerdown', note, true);

    return () => window.removeEventListener('pointerdown', note, true);
  }, []);

  const lastRow = useRef(0);
  const draw = useRef<(clientX: number) => void>(() => {});
  const edge = useEdgeAutoScroll({
    area: () => visibleTrack(scroller?.current ?? null),
    axis: 'x',
    onFrame: (pointer) => draw.current(pointer.x),
    scroller,
  });

  const days = range.days.length;

  const dayAt = (clientX: number, track: HTMLElement) => {
    const index = Math.floor((clientX - track.getBoundingClientRect().left) / dayWidth);

    return Math.min(days - 1, Math.max(0, index));
  };

  const rowAt = (clientY: number, track: HTMLElement) => {
    const rows = Math.max(1, Math.floor((track.clientHeight - TRACK_PADDING * 2) / ROW_HEIGHT));
    const offset = clientY - track.getBoundingClientRect().top - TRACK_PADDING;

    return Math.min(rows - 1, Math.max(0, Math.floor(offset / ROW_HEIGHT)));
  };

  const onBar = (pointer: PointerEvent<HTMLElement>) => {
    if (pointer.target instanceof Element && pointer.target.closest('.frog-timeline__bar')) {
      return true;
    }

    const titles = pointer.currentTarget.querySelectorAll(
      '.frog-timeline__bar[data-label-outside] > .frog-timeline__bar-content',
    );

    return [...titles].some((title) => {
      const box = title.getBoundingClientRect();

      return (
        pointer.clientX >= box.left &&
        pointer.clientX <= box.right &&
        pointer.clientY >= box.top &&
        pointer.clientY <= box.bottom
      );
    });
  };

  const hover = (band: string) => (pointer: PointerEvent<HTMLElement>) => {
    if (!onCreate || pressing.current || pointer.pointerType !== 'mouse') return;
    if (busy || !HOVER_MODES.includes(mode) || dayWidth <= 0 || onBar(pointer)) {
      if (draft) setDraft(null);

      return;
    }

    const first = dayAt(pointer.clientX, pointer.currentTarget);
    const row = rowAt(pointer.clientY, pointer.currentTarget);

    if (draft?.band === band && draft.first === first && draft.row === row) return;

    setDraft({
      band,
      drawing: false,
      first,
      last: createSpan(first, undefined, mode).last,
      row,
    });
  };

  const leave = () => {
    if (!pressing.current) setDraft(null);
  };

  const press = (band: string, pointer: PointerEvent<HTMLElement>, before?: () => void) => {
    if (!onCreate || pointer.button !== 0 || pointer.shiftKey || dayWidth <= 0) return false;
    if (busy || busyAtPress.current || onBar(pointer)) return false;

    const track = pointer.currentTarget;
    const touch = pointer.pointerType === 'touch';
    const threshold = touch ? TOUCH_THRESHOLD : MOUSE_THRESHOLD;
    const startX = pointer.clientX;
    const startScroll = scroller.current?.scrollLeft ?? 0;
    const left = track.getBoundingClientRect().left + startScroll;
    const from = dayAt(startX, track);
    const row = rowAt(pointer.clientY, track);
    let to: number | undefined;

    lastRow.current = row;

    pressing.current = true;
    if (!touch) pointer.preventDefault();

    const indexAt = (clientX: number) => {
      const scrolled = scroller.current?.scrollLeft ?? 0;

      return Math.min(days - 1, Math.max(0, Math.floor((clientX - left + scrolled) / dayWidth)));
    };

    const stop = () => {
      edge.end();
      pressing.current = false;
      setDraft(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', cancel);
    };

    draw.current = (clientX) => {
      const next = indexAt(clientX);

      if (next === to) return;
      to = next;
      setDraft({ band, drawing: true, row, ...createSpan(from, to, mode) });
    };

    const move = (event: globalThis.PointerEvent) => {
      if (to === undefined && Math.abs(event.clientX - startX) < threshold) return;
      if (touch) return stop();
      if (to === undefined) edge.begin({ x: startX, y: event.clientY });
      edge.move({ x: event.clientX, y: event.clientY });
      draw.current(event.clientX);
    };

    const finish = () => {
      const span = createSpan(from, to, mode);

      stop();
      before?.();
      onCreate(createTimelineRange(span, range, dateOnly), band);
    };

    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') stop();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', cancel);

    return true;
  };

  const placeholderRow = () => lastRow.current;

  return { draft, hover, leave, placeholderRow, press };
}
