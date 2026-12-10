/** Whole seconds as `h:mm`, the way the Time list shows a duration. */
export function hoursAndMinutes(seconds: number): string {
  const minutes = Math.round(seconds / 60);

  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Hours as a number with at most two decimals, for invoice lines. */
export function hoursOf(seconds: number): number {
  return Math.round((seconds / 3600) * 100) / 100;
}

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
