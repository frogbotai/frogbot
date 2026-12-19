const DAY = 86_400_000;

/**
 * `date`'s calendar day on the server's clock, as midnight UTC. Day-only date fields are stored
 * at noon UTC of their day, so a stored date is before this exactly when its day is before
 * `date`'s day, in every time zone.
 */
export const calendarDay = (date: Date) =>
  new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

/** The calendar day of a stored day-only date, as midnight UTC in milliseconds. */
export const storedDay = (value: unknown) =>
  Math.floor(new Date(String(value)).getTime() / DAY) * DAY;

/** Whether a stored day-only date's day is before `today`'s day. A date due today is not past. */
export const isPastDue = (value: unknown, today: Date) =>
  Boolean(value) &&
  new Date(String(value)).getTime() < calendarDay(today).getTime();
