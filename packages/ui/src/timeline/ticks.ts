import { getWeekendDays, type TimelineMode, type TimelineRange } from './core.js';

/** One header cell, in days from the range's start. */
export type TimelineTick = { first: number; label: string; span: number; weekend?: boolean };

/** A timeline's two header rows and the gridlines under them. */
export type TimelineTicks = {
  bottom: TimelineTick[];
  /** Gridlines drawn as lines: one at each bottom cell, and faint ones where `faint` is set. */
  lines: { faint: boolean; first: number }[];
  /** A faint gridline every `period` days from `offset`, drawn as one gradient per track. */
  minor?: { offset: number; period: number };
  top: TimelineTick[];
};

const noon = (key: string) => new Date(`${key}T12:00:00Z`);

function quarterOf(key: string): number {
  return Math.floor((Number(key.slice(5, 7)) - 1) / 3) + 1;
}

function group(days: string[], keyOf: (day: string, index: number) => string) {
  const cells: { day: string; first: number; key: string; span: number }[] = [];

  days.forEach((day, index) => {
    const key = keyOf(day, index);
    const last = cells.at(-1);

    if (last?.key === key) last.span += 1;
    else cells.push({ day, first: index, key, span: 1 });
  });

  return cells;
}

/**
 * The header for a range: month over day by day, month over week ranges by week, quarter over
 * month by month, and year over quarter by quarter. Labels use `Intl` in `locale`; weeks start on
 * `weekStartsOn`.
 */
export function getTicks(
  range: TimelineRange,
  mode: TimelineMode,
  { locale = 'en-US', weekStartsOn = 0 }: { locale?: string; weekStartsOn?: number } = {},
): TimelineTicks {
  const { days } = range;
  const date = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });

  const year = date({ year: 'numeric' });
  const weekday = (key: string) => noon(key).getUTCDay();
  const weekOf = (key: string, index: number) =>
    String(index - ((weekday(key) - weekStartsOn + 7) % 7));

  const cells = (
    keyOf: (day: string, index: number) => string,
    label: (day: string, first: number, span: number) => string,
  ): TimelineTick[] =>
    group(days, keyOf).map(({ day, first, span }) => ({
      first,
      label: label(day, first, span),
      span,
    }));

  const firstWeekday = days[0] ? weekday(days[0]) : 0;
  const weeks = { offset: (weekStartsOn - firstWeekday + 7) % 7, period: 7 };
  let top: TimelineTick[];
  let bottom: TimelineTick[];
  let faint: number[] = [];
  let minor: TimelineTicks['minor'];

  if (mode === 'day') {
    const month = date({ month: 'long', year: 'numeric' });
    const letter = date({ weekday: 'narrow' });
    const weekend = getWeekendDays(weekStartsOn);

    top = cells(
      (day) => day.slice(0, 7),
      (day) => month.format(noon(day)),
    );

    bottom = days.map((day, first) => ({
      first,
      label: `${letter.format(noon(day))} ${Number(day.slice(8))}`,
      span: 1,
      weekend: weekend.includes(weekday(day)),
    }));
  } else if (mode === 'week') {
    const month = date({ month: 'short', year: 'numeric' });
    const span = date({ day: 'numeric', month: 'short' });

    top = cells(
      (day) => day.slice(0, 7),
      (day) => month.format(noon(day)),
    );

    bottom = cells(weekOf, (day) => {
      const start = noon(day).getTime() - ((weekday(day) - weekStartsOn + 7) % 7) * 86_400_000;

      return span.formatRange(new Date(start), new Date(start + 6 * 86_400_000));
    });

    minor = { offset: 0, period: 1 };
  } else if (mode === 'month') {
    const month = date({ month: 'short' });

    top = cells(
      (day) => `${day.slice(0, 4)}-${quarterOf(day)}`,
      (day) => `Q${quarterOf(day)} ${year.format(noon(day))}`,
    );

    bottom = cells(
      (day) => day.slice(0, 7),
      (day) => month.format(noon(day)),
    );

    minor = weeks;
  } else {
    top = cells(
      (day) => day.slice(0, 4),
      (day) => year.format(noon(day)),
    );

    bottom = cells(
      (day) => `${day.slice(0, 4)}-${quarterOf(day)}`,
      (day) => `Q${quarterOf(day)}`,
    );

    faint = group(days, (day) => day.slice(0, 7)).map(({ first }) => first);
  }

  const strong = new Set(bottom.map(({ first }) => first));
  const lines = [
    ...bottom.map(({ first }) => ({ faint: false, first })),
    ...faint.filter((first) => !strong.has(first)).map((first) => ({ faint: true, first })),
  ];

  return { bottom, lines, minor, top };
}
