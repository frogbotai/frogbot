import { formatEventTime, plainSpaces } from '../../../calendar/core/locale.js';
import { getItemEnds, type TimelineDateOnly } from '../../../timeline/core.js';

/**
 * Where a calendar move or resize put an item, for its undo toast: the day and both times
 * ("Wed, Jun 17, 10 – 11a"), both days and times when it ends on another day, and the day or
 * days of an all-day item.
 */
export function calendarUndoTarget({
  dateOnly,
  end,
  locale,
  start,
  timeZone,
}: {
  dateOnly: boolean;
  end?: string;
  locale: string;
  start: string;
  timeZone?: string;
}): string {
  const zone = dateOnly ? 'UTC' : timeZone;
  const day = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: zone,
    weekday: 'short',
  });

  const [from, to] = [day.format(new Date(start)), end ? day.format(new Date(end)) : undefined];

  if (dateOnly) return to && to !== from ? `${from} – ${to}` : from;

  if (!end) return `${from}, ${formatEventTime(start, undefined, { locale, timeZone })}`;

  if (to === from) return `${from}, ${formatEventTime(start, end, { locale, timeZone })}`;

  const moment = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
    timeZone,
    weekday: 'short',
  });

  return plainSpaces(`${moment.format(new Date(start))} – ${moment.format(new Date(end))}`);
}

/**
 * Where a timeline move or resize put a bar, for its undo toast: the days its hover card names
 * ("Jun 19 – Jun 26"), with the year only when either end falls outside `now`'s year.
 */
export function timelineUndoTarget(
  bar: { end?: string; start?: string },
  {
    dateOnly,
    locale,
    now = new Date(),
    timeZone,
  }: { dateOnly?: TimelineDateOnly; locale: string; now?: Date; timeZone?: string | null },
): string {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ends = getItemEnds(bar, zone, dateOnly);

  if (!ends) return '';

  const dates = [ends.first, ...(ends.last ? [ends.last] : [])];
  const yearOf = (value: Date, valueZone: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: valueZone, year: 'numeric' }).format(value);

  const otherYear = dates.some(
    ({ date, timeZone: dateZone }) => yearOf(date, dateZone) !== yearOf(now, zone),
  );

  const [from, to] = dates.map(({ date, timeZone: dateZone }) =>
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: dateZone,
      ...(otherYear ? { year: 'numeric' } : {}),
    }).format(date),
  );

  return to && to !== from ? `${from} – ${to}` : from;
}
