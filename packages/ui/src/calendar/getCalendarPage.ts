import { type CalendarEvent, getVisibleRange, stepCalendarDate } from './core/index.js';
import type { UseCalendarProps } from './useCalendar.js';

/** The days the calendar shows at a date, and how its arrows and Today button move that date. */
export function getCalendarPage({
  date,
  dateOnly,
  days,
  mode,
  onNavigate,
  timeZone,
  weekStartsOn,
}: Pick<
  UseCalendarProps<CalendarEvent>,
  'date' | 'dateOnly' | 'days' | 'mode' | 'onNavigate' | 'timeZone' | 'weekStartsOn'
>) {
  const navigate = (direction: 'next' | 'previous' | 'today') => {
    if (direction === 'today') return onNavigate?.(new Date().toISOString());

    onNavigate?.(
      stepCalendarDate({
        date,
        days,
        direction: direction === 'next' ? 1 : -1,
        mode,
        timeZone,
      }),
    );
  };

  return {
    navigate,
    range: getVisibleRange({ date, dateOnly, days, mode, timeZone, weekStartsOn }),
  };
}
