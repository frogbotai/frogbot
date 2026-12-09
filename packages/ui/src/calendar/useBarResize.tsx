'use client';

import type { PointerEvent } from 'react';
import { useState } from 'react';

import { barDays, dayRangeLabel, resizeDays } from './core/gesture.js';
import type { CalendarEvent } from './core/index.js';
import type { CalendarChange, CalendarPlacement, CalendarResizeEdge } from './useCalendar.js';
import { type GesturePoint, trackGesture } from './useGesture.js';

/** The pill that follows a bar resize: `Dec 7 – 11 · 5 days`, beside the pointer. */
export type BarResizeLabel = { text: string; x: number; y: number };

/**
 * Stretches multi-day bars by their ends in month view and the all-day row (128). The day under
 * the pointer is read from the cell's `data-calendar-day` under the bars, so hidden or narrow days count right;
 * outside any cell the last day holds. Previews through the drop highlight and commits once.
 */
export function useBarResize<T extends CalendarEvent>({
  dateOnly = false,
  endDateOnly = false,
  locale,
  onCommit,
  onPreview,
  timeZone,
}: {
  dateOnly?: boolean;
  endDateOnly?: boolean;
  locale: string;
  onCommit: (change: CalendarChange<T>) => Promise<void> | void;
  onPreview: (placement: CalendarPlacement | null) => void;
  timeZone: string;
}) {
  const [label, setLabel] = useState<BarResizeLabel | null>(null);
  const options = { dateOnly, endDateOnly, timeZone };

  const begin = (event: T, edge: CalendarResizeEdge, press: PointerEvent) => {
    let day: string | null = null;
    const change = () => (day ? { ...resizeDays({ ...options, day, edge, event }), event } : null);

    const stop = () => {
      onPreview(null);
      setLabel(null);
    };

    const show = (point: GesturePoint) => {
      const cell = document
        .elementsFromPoint(point.x, point.y)
        .find(
          (element): element is HTMLElement =>
            element instanceof HTMLElement && 'calendarDay' in element.dataset,
        );

      if (cell?.dataset.calendarDay) day = cell.dataset.calendarDay;

      const next = change();

      if (!next) return;

      const [first, last] = barDays(next, options);

      onPreview({ end: next.end, key: first, kind: 'day', start: next.start });
      setLabel({ text: dayRangeLabel(first, last, locale), x: point.x, y: point.y });
    };

    trackGesture({
      dragging: true,
      element: press.currentTarget as HTMLElement,
      onCancel: stop,
      onDrag: show,
      onEnd: (point) => {
        show(point);
        const next = change();
        stop();
        if (next && !sameRange(next, event)) void onCommit(next);
      },
      press,
    });
  };

  return { begin, label };
}

function sameRange(next: { end: string; start: string }, event: CalendarEvent): boolean {
  return (
    Date.parse(next.start) === Date.parse(event.start) &&
    Date.parse(next.end) === Date.parse(event.end ?? event.start)
  );
}

/** The resize pill, fixed just above the pointer. */
export function BarResizePill({ label }: { label: BarResizeLabel | null }) {
  if (!label) return null;

  return (
    <span
      aria-hidden="true"
      className="frog-calendar__edge-time frog-calendar__edge-time--bar"
      style={{ left: label.x, top: label.y }}
    >
      {label.text}
    </span>
  );
}
