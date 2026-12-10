'use client';

import { useMemo } from 'react';

import { setPath } from '../cells.js';
import { useCreateDefaults } from '../controls/createDefaults.client.js';
import { calendarCreateRange } from './data.js';

/** Deep-merges the patches `setPath` builds, so a start and an end inside one group stay together. */
export function mergePaths(...values: Record<string, unknown>[]): Record<string, unknown> {
  return values.reduce<Record<string, unknown>>((result, value) => {
    for (const [key, item] of Object.entries(value)) {
      result[key] =
        item && typeof item === 'object' && !Array.isArray(item)
          ? mergePaths(
              (result[key] as Record<string, unknown>) ?? {},
              item as Record<string, unknown>,
            )
          : item;
    }

    return result;
  }, {});
}

/**
 * Gives the frame's create buttons the calendar's selected day at the next round hour, and returns
 * the same defaults for the calendar's own create button. `undefined` when the viewer can't create.
 */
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
}): (() => Record<string, unknown>) | undefined {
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

  return createDefaults;
}
