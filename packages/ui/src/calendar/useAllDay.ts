'use client';

import { useMemo } from 'react';

import type { CalendarEvent } from './core/index.js';
import { isAllDayEvent } from './useCalendar.js';

/** `isAllDayEvent` that works out each event once, until its times, the zone or `dateOnly` change. */
export function useAllDay<T extends CalendarEvent>({
  dateOnly = false,
  timeZone,
}: {
  dateOnly?: boolean;
  timeZone: string;
}): (event: T) => boolean {
  return useMemo(() => {
    const known = new WeakMap<T, { start: T['start']; end: T['end']; allDay: boolean }>();

    return (event: T) => {
      const { end, start } = event;
      const last = known.get(event);

      if (last && last.start === start && last.end === end) return last.allDay;

      const allDay = isAllDayEvent(event, { dateOnly, timeZone });

      known.set(event, { allDay, end, start });

      return allDay;
    };
  }, [dateOnly, timeZone]);
}
