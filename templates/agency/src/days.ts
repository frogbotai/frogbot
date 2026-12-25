const DAY = 86_400_000;

/**
 * `date`'s calendar day on the server's clock, as midnight UTC. Day-only date fields are stored
 * at noon UTC of their day, so a stored date is before this exactly when its day is before
 * `date`'s day, in every time zone.
 */
export const calendarDay = (date: Date) =>
  new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

/** The calendar day of a stored day-only date, as midnight UTC in milliseconds. */
export const dayStart = (value: unknown) =>
  Math.floor(new Date(String(value)).getTime() / DAY) * DAY;

/** Whether a stored day-only date's day is before `today`'s day. A date due today is not past. */
export const isPastDue = (value: unknown, today: Date) =>
  Boolean(value) &&
  new Date(String(value)).getTime() < calendarDay(today).getTime();

/** Monday 00:00 to the next Monday 00:00 around `today`, in the server's time zone. */
export function weekOf(today: Date): { start: Date; end: Date } {
  const start = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );

  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));

  const end = new Date(start);

  end.setDate(end.getDate() + 7);

  return { start, end };
}

/** A `YYYY-MM-DD` day stored at noon UTC, the way day-only date fields and the sample records store it. */
export function storedDay(day: string): string {
  return `${day}T12:00:00.000Z`;
}

/** `YYYY-MM-DD` for a date in the server's time zone. */
export function dayOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${date.getFullYear()}-${month}-${day}`;
}
