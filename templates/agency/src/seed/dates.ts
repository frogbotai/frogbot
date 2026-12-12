const DAY = 24 * 60 * 60 * 1000;

/**
 * A calendar date `days` after `today`, stored at noon UTC the way day-only date fields are. The
 * day is `today`'s date where the server runs, so "due today" means today on the person's clock.
 */
export function day(today: Date, days: number): string {
  return new Date(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate(), 12) +
      days * DAY,
  ).toISOString();
}

/** A moment `days` after `today` at `hour`:`minute` on the server's clock, for meetings. */
export function at(
  today: Date,
  days: number,
  hour: number,
  minute = 0,
): string {
  const moment = new Date(today);

  moment.setDate(moment.getDate() + days);
  moment.setHours(hour, minute, 0, 0);

  return moment.toISOString();
}
