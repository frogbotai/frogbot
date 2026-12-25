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

/**
 * The calendar offset of the `count`th working day after `today`, or before it when negative, so
 * tomorrow's meetings land on the next working day whatever day `today` is. 0 stays today.
 */
export function workday(today: Date, count: number): number {
  let offset = 0;

  for (let left = Math.abs(count); left > 0;) {
    offset += Math.sign(count);

    const weekdayOf = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    ).getDay();

    if (weekdayOf !== 0 && weekdayOf !== 6) left -= 1;
  }

  return offset;
}

/** A day offset moved back off a weekend, so time is logged Monday to Friday. */
export function weekday(today: Date, offset: number): number {
  const date = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + offset,
  );

  const shift = date.getDay() === 0 ? 2 : date.getDay() === 6 ? 1 : 0;

  return offset - shift;
}
