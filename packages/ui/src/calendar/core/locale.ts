import type { Locale } from 'date-fns';

/** A day of the week, `0` for Sunday to `6` for Saturday. */
export type WeekDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const SUNDAY_FIRST = new Set(['en-US', 'en-CA', 'ja', 'he', 'pt-BR']);

type WeekInfoLocale = Intl.Locale & {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
};

function localeWeekStart(lang: string): WeekDay | undefined {
  try {
    const locale = new Intl.Locale(lang) as WeekInfoLocale;
    const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay;

    return typeof firstDay === 'number' ? ((firstDay % 7) as WeekDay) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The first day of the week: the app's `admin.weekStartsOn`, else the admin language's date-fns
 * locale (the one Payload's date picker uses), else `Intl.Locale#getWeekInfo`, else Sunday for
 * `en-US`, `en-CA`, `ja`, `he` and `pt-BR` and Monday for every other language.
 */
export function weekStartFor(
  lang: string,
  { configured, dateFNS }: { configured?: WeekDay; dateFNS?: Locale } = {},
): WeekDay {
  if (configured !== undefined) return configured;

  const fromDateFNS = dateFNS?.options?.weekStartsOn;

  if (fromDateFNS !== undefined) return fromDateFNS;

  const fromIntl = localeWeekStart(lang);

  if (fromIntl !== undefined) return fromIntl;

  const base = lang.split('-')[0];

  return SUNDAY_FIRST.has(lang) || SUNDAY_FIRST.has(base) || lang === 'en' ? 0 : 1;
}

/** Whether `lang` writes times on a 12-hour (`h12`) or a 24-hour (`h23`) clock. */
export function hourCycleFor(lang: string): 'h12' | 'h23' {
  const { hour12, hourCycle } = new Intl.DateTimeFormat(lang, {
    hour: 'numeric',
  }).resolvedOptions();

  if (hourCycle) return hourCycle === 'h11' || hourCycle === 'h12' ? 'h12' : 'h23';

  return hour12 === false ? 'h23' : 'h12';
}

/** Intl text with the no-break and thin spaces ICU emits turned into plain spaces. */
export function plainSpaces(text: string): string {
  return text.replace(/[\u00a0\u2009\u202f]/g, ' ');
}

type ClockParts = { hour: string; minute: string; period?: string; zone: string };

function clockParts(
  date: Date,
  { hour12, locale, timeZone }: { hour12: boolean; locale: string; timeZone?: string },
): ClockParts {
  const parts = new Intl.DateTimeFormat(locale, {
    hour: hour12 ? 'numeric' : '2-digit',
    hourCycle: hour12 ? 'h12' : 'h23',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).formatToParts(date);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    plainSpaces(parts.find((entry) => entry.type === type)?.value ?? '');

  return {
    hour: part('hour'),
    minute: part('minute'),
    period: part('dayPeriod') || undefined,
    zone: part('timeZoneName'),
  };
}

const LATIN_PERIOD = /^([ap])\.?\s?m\.?$/i;

function shortPeriod(period: string | undefined): string | undefined {
  const match = period ? LATIN_PERIOD.exec(period) : null;

  return match ? match[1].toLowerCase() : undefined;
}

function clock({ hour, minute }: ClockParts, hour12: boolean): string {
  return hour12 && minute === '00' ? hour : `${hour}:${minute}`;
}

/**
 * A calendar event's time, compact and in the viewer's clock: `9 – 9:30a`, `11a – 1p` and `9:30a`
 * on a 12-hour clock, `09:00 – 09:30` on a 24-hour one. When the zone's offset changes between
 * start and end, as on a daylight-saving day, each side names its zone: `1:30 EDT – 1:15 EST`.
 */
export function formatEventTime(
  start: Date | number | string,
  end: Date | number | string | undefined,
  {
    hour12: hour12Option,
    locale,
    timeZone,
  }: { hour12?: boolean; locale: string; timeZone?: string },
): string {
  const hour12 = hour12Option ?? hourCycleFor(locale) === 'h12';
  const options = { hour12, locale, timeZone };
  const from = clockParts(new Date(start), options);
  const to = end === undefined ? undefined : clockParts(new Date(end), options);
  const fromPeriod = shortPeriod(from.period);
  const toPeriod = to ? shortPeriod(to.period) : undefined;

  if (hour12 && (!fromPeriod || (to && !toPeriod))) {
    const format = new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      hourCycle: 'h12',
      minute: '2-digit',
      timeZone,
    });

    return plainSpaces(
      [
        format.format(new Date(start)),
        ...(end === undefined ? [] : [format.format(new Date(end))]),
      ].join(' – '),
    );
  }

  const suffix = (period: string | undefined) => (hour12 ? (period ?? '') : '');

  if (!to) return `${clock(from, hour12)}${suffix(fromPeriod)}`;

  if (from.zone !== to.zone) {
    const shared = fromPeriod === toPeriod;
    const side = (parts: ClockParts, period: string | undefined) =>
      `${clock(parts, hour12)}${shared ? '' : suffix(period)} ${parts.zone}`;

    return `${side(from, fromPeriod)} – ${side(to, toPeriod)}`;
  }

  const startText = `${clock(from, hour12)}${fromPeriod === toPeriod ? '' : suffix(fromPeriod)}`;

  return `${startText} – ${clock(to, hour12)}${suffix(toPeriod)}`;
}

type TitleRange = { end: string; start: string; timeZone: string };

/**
 * The header title for the visible range, in the admin language: `December 2026` for a month,
 * `Dec 6 – 12, 2026` for a week (`Nov 29 – Dec 5, 2026` across months, `Dec 27, 2026 – Jan 2, 2027`
 * across years), and `Saturday, December 5, 2026` for a day.
 */
export function calendarTitle(
  mode: 'day' | 'month' | 'week',
  range: TitleRange,
  locale: string,
): string {
  const start = new Date(range.start);
  const { timeZone } = range;

  if (mode === 'day') {
    return plainSpaces(
      new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'long',
        timeZone,
        weekday: 'long',
        year: 'numeric',
      }).format(start),
    );
  }

  if (mode === 'month') {
    const middle = new Date((start.getTime() + new Date(range.end).getTime()) / 2);

    return plainSpaces(
      new Intl.DateTimeFormat(locale, { month: 'long', timeZone, year: 'numeric' }).format(middle),
    );
  }

  return plainSpaces(
    new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone,
      year: 'numeric',
    }).formatRange(start, new Date(new Date(range.end).getTime() - 1)),
  );
}
