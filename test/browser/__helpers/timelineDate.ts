const DAY = 86_400_000;

/**
 * The first visible day a timeline URL needs to show the same days the old snapped ranges did: the
 * week's Sunday by day, two weeks before it by week, and the 1st by month.
 */
export function timelineStart(date: string, mode: string): string {
  const day = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  const sunday = day.getTime() - day.getUTCDay() * DAY;
  const start =
    mode === 'month'
      ? Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1, 12)
      : sunday - (mode === 'week' ? 14 : 0) * DAY;

  return new Date(start).toISOString().slice(0, 10);
}
