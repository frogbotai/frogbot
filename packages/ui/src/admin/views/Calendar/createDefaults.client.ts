'use client';

import { useMemo } from 'react';

import { mergePaths, setPath } from '../cells.js';
import { useCreateDefaults } from '../controls/createDefaults.client.js';
import { calendarCreateRange } from './data.js';

/** Gives the frame's create buttons the calendar's selected day at the next round hour. */
export function useCalendarCreateDefaults({
  canCreate,
  date,
  dateOnly,
  end,
  endDateOnly,
  start,
  timeZone,
}: {
  canCreate: boolean;
  date: string;
  dateOnly?: boolean;
  end?: string;
  endDateOnly?: boolean;
  start: string;
  timeZone?: string | null;
}): void {
  const createDefaults = useMemo(
    () =>
      canCreate && timeZone
        ? () => {
            const value = calendarCreateRange({
              date,
              dateOnly,
              endDateOnly,
              now: Date.now(),
              timeZone,
            });

            return mergePaths(
              setPath(start, value.start),
              ...(end ? [setPath(end, value.end)] : []),
            );
          }
        : undefined,
    [canCreate, date, dateOnly, end, endDateOnly, start, timeZone],
  );

  useCreateDefaults(createDefaults);
}
