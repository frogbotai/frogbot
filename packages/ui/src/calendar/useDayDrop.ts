'use client';

import { useDroppable } from '@dnd-kit/core';
import { addDays, format } from 'date-fns';

import type { CalendarPlacement } from './useCalendar.js';

/** Makes a cell the drop target for a day, up to the next midnight; returns the cell's ref. */
export function useDayDrop(prefix: 'all-day' | 'month', date: Date) {
  const key = format(date, 'yyyy-MM-dd');
  const drop = useDroppable({
    data: {
      slotAt: (): CalendarPlacement => ({
        end: addDays(date, 1).toISOString(),
        key,
        kind: 'day',
        start: date.toISOString(),
      }),
    },
    id: `${prefix}-${key}`,
  });

  return drop.setNodeRef;
}
