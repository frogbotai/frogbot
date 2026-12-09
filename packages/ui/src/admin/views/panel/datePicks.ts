/** A date the panel's date picker offers one click away; `null` clears the field. */
export type QuickPick = {
  date: Date | null;
  key: 'clear' | 'nextWeek' | 'today' | 'tomorrow' | 'weekLater';
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** The next given weekday after today (0 is Sunday): on a Monday, next Monday is a week away. */
export function nextWeekday(now: Date, weekday: number): Date {
  const ahead = (weekday - now.getDay() + 7) % 7 || 7;

  return addDays(startOfDay(now), ahead);
}

/**
 * The value to store for a day picked in the user's zone: noon UTC on that date for a field without
 * a time, as Payload's date picker stores it, or that local day at `time` for a field with one.
 */
export function pickedValue(
  day: Date,
  { time, withTime }: { time?: { hours: number; minutes: number }; withTime: boolean },
): Date {
  if (!withTime) return new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12));

  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    time?.hours ?? 9,
    time?.minutes ?? 0,
  );
}

/**
 * Today, Tomorrow, Next week (Monday), a week from today, and Clear when the field isn't required.
 * A field with a time keeps the current value's time, or 9:00 when it has none.
 */
export function quickPicks({
  current,
  now,
  required,
  withTime,
}: {
  current?: Date | null;
  now: Date;
  required: boolean;
  withTime: boolean;
}): QuickPick[] {
  const time = current ? { hours: current.getHours(), minutes: current.getMinutes() } : undefined;
  const at = (day: Date) => pickedValue(day, { time, withTime });
  const today = startOfDay(now);

  return [
    { date: at(today), key: 'today' as const },
    { date: at(addDays(today, 1)), key: 'tomorrow' as const },
    { date: at(nextWeekday(now, 1)), key: 'nextWeek' as const },
    { date: at(addDays(today, 7)), key: 'weekLater' as const },
    ...(required ? [] : [{ date: null, key: 'clear' as const }]),
  ];
}

/** The step of the time list nearest to `date`, as hours and minutes. */
export function nearestStep(date: Date, step: number): { hours: number; minutes: number } {
  const total = Math.round((date.getHours() * 60 + date.getMinutes()) / step) * step;
  const minutes = Math.min(total, 24 * 60 - step);

  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

function monthFirst(locale: string): boolean {
  try {
    const parts = new Intl.DateTimeFormat(locale).formatToParts(new Date(2026, 11, 9));
    const order = parts
      .map(({ type }) => type)
      .filter((type) => type === 'day' || type === 'month');

    return order[0] === 'month';
  } catch {
    return true;
  }
}

type Time = { hours: number; minutes: number };

function readTime(text: string): { rest: string; time?: Time } | undefined {
  const pattern = /(?:^|\s)(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?(?=\s|$)/gi;
  const match = [...text.matchAll(pattern)].find(([, , minutes, meridiem]) => minutes || meridiem);
  if (!match) return { rest: text };
  const [whole, h, m, meridiem] = match;
  let hours = Number(h);
  const minutes = m ? Number(m) : 0;
  if (minutes > 59) return undefined;

  if (meridiem) {
    if (hours < 1 || hours > 12) return undefined;
    hours = (hours % 12) + (meridiem.toLowerCase().startsWith('p') ? 12 : 0);
  } else if (hours > 23) {
    return undefined;
  }

  return { rest: text.replace(whole, ' ').trim(), time: { hours, minutes } };
}

function validDay(year: number, month: number, day: number): Date | undefined {
  const date = new Date(year, month, day);

  return date.getMonth() === month && date.getDate() === day ? date : undefined;
}

function readDay(text: string, now: Date, locale: string): Date | null | undefined {
  const word = text.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!word) return null;
  if (word === 'today' || word === 'now') return startOfDay(now);
  if (word === 'tomorrow' || word === 'tmr' || word === 'tom') return addDays(startOfDay(now), 1);
  if (word === 'yesterday') return addDays(startOfDay(now), -1);

  const next = word.startsWith('next ');
  const name = next ? word.slice(5) : word;
  const weekday = WEEKDAYS.findIndex((full) => name.length >= 3 && full.startsWith(name));

  if (weekday >= 0) {
    const ahead = (weekday - now.getDay() + 7) % 7;

    return addDays(startOfDay(now), next ? ahead || 7 : ahead);
  }

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(word);
  if (iso) return validDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  const numeric = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\.?$/.exec(text.trim());

  if (numeric) {
    const [first, second] = [Number(numeric[1]), Number(numeric[2])];
    const [month, day] = monthFirst(locale) ? [first, second] : [second, first];
    const year = numeric[3]
      ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3])
      : now.getFullYear();

    return validDay(year, month - 1, day);
  }

  const named =
    /^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(word) ??
    /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{4}))?$/.exec(word);

  if (named) {
    const [monthWord, dayText] = /^\d/.test(named[1]) ? [named[2], named[1]] : [named[1], named[2]];
    const month = MONTHS.findIndex((full) => monthWord.length >= 3 && full.startsWith(monthWord));
    if (month < 0) return undefined;

    return validDay(named[3] ? Number(named[3]) : now.getFullYear(), month, Number(dayText));
  }

  return undefined;
}

/**
 * Reads a typed date in English: "today", "tomorrow", "fri", "next mon", "dec 9", "9 dec 2027",
 * "12/9" (in the locale's day and month order), "2026-12-09", with an optional time such as
 * "3pm", "9:30" or "15:00". A time alone applies to `base`, else today; on a date-only field
 * (`withTime: false`) the base's day is its UTC date, the day Payload stored. Anything else is
 * `undefined`.
 */
export function parseTypedDate(
  text: string,
  {
    base,
    locale = 'en-US',
    now,
    withTime = true,
  }: { base?: Date | null; locale?: string; now: Date; withTime?: boolean },
): undefined | { date: Date; hasTime: boolean } {
  const read = readTime(text.trim());
  if (!read) return undefined;
  const day = readDay(read.rest, now, locale);
  if (day === undefined) return undefined;
  if (day === null && !read.time) return undefined;
  const baseDay =
    base && !withTime
      ? new Date(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate())
      : startOfDay(base ?? now);

  const date = day ?? baseDay;

  if (read.time) date.setHours(read.time.hours, read.time.minutes, 0, 0);

  return { date, hasTime: Boolean(read.time) };
}

const wallClock = (date: Date) =>
  Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );

function fromWallClock(time: number): Date {
  const wall = new Date(time);

  return new Date(
    wall.getUTCFullYear(),
    wall.getUTCMonth(),
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    wall.getUTCSeconds(),
    wall.getUTCMilliseconds(),
  );
}

/**
 * Keeps a start and end pair in order when one of them changes: a start moved past the end moves
 * the end by as much on the local clock (the duration stays, across DST too), and an end set before the start swaps the two, as in
 * Asana. Returns the pair to save.
 */
export function pairRange({
  changed,
  end,
  previous,
  start,
}: {
  changed: 'end' | 'start';
  end: Date | null;
  previous: Date | null;
  start: Date | null;
}): { end: Date | null; start: Date | null } {
  if (!start || !end || start.getTime() <= end.getTime()) return { end, start };

  if (changed === 'end') return { end: start, start: end };

  const delta = wallClock(start) - wallClock(previous ?? end);
  const moved = fromWallClock(wallClock(end) + Math.max(delta, 0));

  return { end: moved.getTime() < start.getTime() ? start : moved, start };
}
