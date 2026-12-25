import { daysBetween, shiftKey } from '../calendar/core/index.js';
import {
  centerTimelineDate,
  getItemDays,
  MODE_SPEC,
  TIMELINE_ZOOMS,
  type TimelineDateOnly,
  type TimelineItem,
  type TimelineMode,
} from './core.js';

/** How many upcoming records the fit looks at. */
export const FIT_LIMIT = 5;

/** The track width the fit assumes, in px, where it can't measure one, such as on the server. */
export const FIT_WIDTH = 1200;

const LEAD_IN = 200;
const FIT_MODES: TimelineMode[] = ['week', 'month', 'quarter'];

/** The days of empty track before the work, about 200px: 5 by day, 9 by week, 34 by month, 67 by quarter. */
export function leadInDays(dayWidth: number): number {
  return Math.ceil(LEAD_IN / dayWidth);
}

/**
 * The mode and first visible day that fit the work. It takes the next five records that end today
 * or later (or every item, when `upcoming` is false), picks the most zoomed-in of week, month and
 * quarter whose track holds them in `trackWidth`, never day, and starts about 200px before the
 * first of them, or before today when that's later. With nothing upcoming it opens on today at
 * week. A given `mode` is kept, and only the day is fitted.
 */
export function fitRange({
  dateOnly,
  items,
  mode: fixed,
  modes = TIMELINE_ZOOMS,
  timeZone = 'UTC',
  today,
  trackWidth = FIT_WIDTH,
  upcoming = true,
}: {
  dateOnly?: TimelineDateOnly;
  items: TimelineItem[];
  /** A mode already chosen, such as from the URL: only the first visible day is fitted. */
  mode?: TimelineMode;
  modes?: TimelineMode[];
  timeZone?: string;
  /** Today as a `yyyy-MM-dd` key. */
  today: string;
  trackWidth?: number;
  /** Look only at records that end today or later, at most five. */
  upcoming?: boolean;
}): { date: string; mode: TimelineMode } {
  const spans = items
    .flatMap((item) => getItemDays(item, timeZone, dateOnly) ?? [])
    .filter(({ last }) => !upcoming || last >= today)
    .sort((a, b) => a.first.localeCompare(b.first));

  const work = upcoming ? spans.slice(0, FIT_LIMIT) : spans;
  const allowed = FIT_MODES.filter((candidate) => modes.includes(candidate));
  const widest = TIMELINE_ZOOMS.filter((candidate) => modes.includes(candidate)).at(-1) ?? 'week';
  const first = work[0]?.first;
  const last = work.reduce((end, span) => (span.last > end ? span.last : end), first ?? today);
  const length = first ? daysBetween(first, last) : 0;
  const mode =
    fixed ??
    (first
      ? allowed.find((candidate) => length * MODE_SPEC[candidate].minDayWidth < trackWidth)
      : undefined) ??
    (first ? allowed.at(-1) : allowed[0]) ??
    widest;

  const anchor = !first ? today : upcoming && first < today ? today : first;

  return { date: shiftKey(anchor, -leadInDays(MODE_SPEC[mode].minDayWidth)), mode };
}

/**
 * The first visible day for `mode` that keeps a fitted opening's work in view. It undoes the lead-in
 * `fitted` added and centres the day the fit started from, as a phone does when it opens at day on
 * a date the server fitted for week or month.
 */
export function refitTimelineDate({
  compact,
  date,
  fitted,
  mode,
}: {
  compact?: boolean;
  /** The fitted first visible day. */
  date: string;
  /** The mode the date was fitted for. */
  fitted: TimelineMode;
  mode: TimelineMode;
}): string {
  return centerTimelineDate(
    shiftKey(date, leadInDays(MODE_SPEC[fitted].minDayWidth)),
    mode,
    compact,
  );
}
