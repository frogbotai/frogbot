'use client';

import { useMemo } from 'react';

import type { CalendarEvent } from './core/index.js';
import { isAllDayEvent } from './useCalendar.js';

/** `isAllDayEvent` that works out each event object once, until the zone or `dateOnly` changes. */
export function useAllDay<T extends CalendarEvent>({
  dateOnly = false,
  timeZone,
}: {
  dateOnly?: boolean;
  timeZone: string;
}): (event: T) => boolean {
  return useMemo(() => {
    const known = new WeakMap<T, boolean>();

    return (event: T) => {
      const allDay = known.get(event) ?? isAllDayEvent(event, { dateOnly, timeZone });

      known.set(event, allDay);

      return allDay;
    };
  }, [dateOnly, timeZone]);
}
