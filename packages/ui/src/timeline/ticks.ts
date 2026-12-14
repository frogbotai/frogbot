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
 * The header for a range: month over day by day, week ranges over weekday letters by week, quarter
 * over month by month, and quarter over month names by quarter. The letters and month names always
 * fit, because a week day is at least 24px and a quarter month at least 84px (`MODE_SPEC`). Labels
 * use `Intl` in `locale`; weeks start on `weekStartsOn`.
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
  const weekend = getWeekendDays(weekStartsOn);
  const letter = date({ weekday: 'narrow' });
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

  const quarterKey = (day: string) => `${day.slice(0, 4)}-${quarterOf(day)}`;
  const quarterLabel = (day: string) => `Q${quarterOf(day)} ${year.format(noon(day))}`;
  const months = (options: Intl.DateTimeFormatOptions) => {
    const month = date(options);

    return cells(
      (day) => day.slice(0, 7),
      (day) => month.format(noon(day)),
    );
  };

  const firstWeekday = days[0] ? weekday(days[0]) : 0;
  const weeks = { offset: (weekStartsOn - firstWeekday + 7) % 7, period: 7 };
  let top: TimelineTick[];
  let bottom: TimelineTick[];
  let strong: number[] | undefined;
  let faint: number[] = [];
  let minor: TimelineTicks['minor'];

  if (mode === 'day') {
    top = months({ month: 'long', year: 'numeric' });

    bottom = days.map((day, first) => ({
      first,
      label: `${letter.format(noon(day))} ${Number(day.slice(8))}`,
      span: 1,
      weekend: weekend.includes(weekday(day)),
    }));
  } else if (mode === 'week') {
    const span = date({ day: 'numeric', month: 'short', year: 'numeric' });

    top = cells(weekOf, (day) => {
      const start = noon(day).getTime() - ((weekday(day) - weekStartsOn + 7) % 7) * 86_400_000;

      return span.formatRange(new Date(start), new Date(start + 6 * 86_400_000));
    });

    bottom = days.map((day, first) => ({
      first,
      label: letter.format(noon(day)),
      span: 1,
      weekend: weekend.includes(weekday(day)),
    }));

    strong = top.map(({ first }) => first);
    minor = { offset: 0, period: 1 };
  } else if (mode === 'month') {
    top = cells(quarterKey, quarterLabel);
    bottom = months({ month: 'short' });
    minor = weeks;
  } else {
    top = cells(quarterKey, quarterLabel);
    bottom = months({ month: 'short' });
    strong = top.map(({ first }) => first);
    faint = bottom.map(({ first }) => first);
  }

  const strongLines = strong ?? bottom.map(({ first }) => first);
  const isStrong = new Set(strongLines);
  const lines = [
    ...strongLines.map((first) => ({ faint: false, first })),
    ...faint.filter((first) => !isStrong.has(first)).map((first) => ({ faint: true, first })),
  ];

  return { bottom, lines, minor, top };
}

/** The scale's now pill: `Today` at day zoom, else today's day of the month. */
export function getNowMarker(
  range: TimelineRange,
  mode: TimelineMode,
  offset: number | undefined,
): { label: string; offset: number } | undefined {
  if (offset === undefined) return undefined;

  return {
    label: mode === 'day' ? 'Today' : String(Number(range.days[Math.floor(offset)].slice(8))),
    offset,
  };
}
