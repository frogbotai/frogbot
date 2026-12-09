import { snapWall, wallTimeToInstant } from './core/index.js';
import { createCalendarDay, createCalendarRange } from './createRange.js';
import type { CalendarCreate, CalendarMoveOptions } from './useCalendar.js';

const MINUTES_PER_DAY = 1_440;

/** A spot on the calendar under the pointer: its range, and the day cell when it's one. */
export type CalendarDrop = CalendarCreate & { cell?: HTMLElement };

/**
 * What a drop at `point` schedules (116 rule 4): on a week or day time slot, the snapped wall time
 * under the pointer, kept in that day, for `defaultDuration` minutes; on an all-day or month cell, that whole day
 * (noon UTC for date-only fields). A date-only field dropped on a time slot takes that slot's day,
 * outlined in the all-day row. Nothing off the grid. Reads the grid's day columns and cells by
 * their `data-calendar-time-day` and `data-calendar-day` under every layer, so an event chip over a
 * cell doesn't hide it, and DST resolves as a create does.
 */
export function locateCalendarDrop(
  point: { x: number; y: number },
  {
    dateOnly,
    defaultDuration,
    endDateOnly,
    snap,
    timeZone,
  }: Pick<CalendarMoveOptions, 'dateOnly' | 'endDateOnly'> & {
    defaultDuration: number;
    snap: number;
    timeZone: string;
  },
): CalendarDrop | undefined {
  const stack = document.elementsFromPoint(point.x, point.y);
  const find = (selector: string) =>
    stack.find(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element.matches(selector),
    );

  const column = find('[data-calendar-time-day]');
  const day = column?.dataset.calendarTimeDay;

  if (column && day && dateOnly) {
    const allDay = document.querySelector<HTMLElement>(`[data-calendar-day="${day}"]`) ?? undefined;

    return { ...createCalendarDay(day, timeZone, { dateOnly, endDateOnly }), cell: allDay };
  }

  if (column && day) {
    const rect = column.getBoundingClientRect();
    const ratio = rect.height ? (point.y - rect.top) / rect.height : 0;
    const minutes = Math.max(0, Math.min(MINUTES_PER_DAY, ratio * MINUTES_PER_DAY));
    const latest = wallTimeToInstant(day, MINUTES_PER_DAY, timeZone) - snap * 60_000;
    const start = Math.min(
      snapWall(wallTimeToInstant(day, minutes, timeZone), timeZone, snap),
      latest,
    );

    return createCalendarRange(
      new Date(start).toISOString(),
      new Date(start + defaultDuration * 60_000).toISOString(),
      snap,
      timeZone,
      { dateOnly, endDateOnly },
    );
  }

  const cell = find('[data-calendar-day]');
  const cellDay = cell?.dataset.calendarDay;

  if (!cell || !cellDay) return undefined;

  return { ...createCalendarDay(cellDay, timeZone, { dateOnly, endDateOnly }), cell };
}
