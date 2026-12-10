import { enGB, enUS } from 'date-fns/locale';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getVisibleRange } from '../../../../packages/ui/src/calendar/core/index';
import {
  calendarTitle,
  formatEventTime,
  hourCycleFor,
  type WeekDay,
  weekStartFor,
} from '../../../../packages/ui/src/calendar/core/locale';

const localeProto = Intl.Locale.prototype as { getWeekInfo?: unknown; weekInfo?: unknown };
const weekInfoDescriptors = {
  getWeekInfo: Object.getOwnPropertyDescriptor(localeProto, 'getWeekInfo'),
  weekInfo: Object.getOwnPropertyDescriptor(localeProto, 'weekInfo'),
};

afterEach(() => {
  vi.restoreAllMocks();

  for (const [key, descriptor] of Object.entries(weekInfoDescriptors)) {
    if (descriptor) Object.defineProperty(localeProto, key, descriptor);
  }
});

describe('weekStartFor', () => {
  it('starts the week on the locale’s first day', () => {
    expect(weekStartFor('en-US')).toBe(0);
    expect(weekStartFor('en-GB')).toBe(1);
    expect(weekStartFor('de-DE')).toBe(1);
  });

  it('prefers admin.weekStartsOn, then the date-fns locale', () => {
    expect(weekStartFor('en-US', { configured: 1 })).toBe(1);
    expect(weekStartFor('en-GB', { configured: 6, dateFNS: enGB })).toBe(6);
    expect(weekStartFor('de-DE', { dateFNS: enUS })).toBe(0);
    expect(weekStartFor('en-US', { dateFNS: enGB })).toBe(1);
  });

  it('maps a getWeekInfo firstDay of 7 to Sunday', () => {
    vi.spyOn(
      Intl.Locale.prototype as { getWeekInfo?: () => unknown },
      'getWeekInfo',
    ).mockReturnValue({
      firstDay: 7,
    });

    expect(weekStartFor('fr-FR')).toBe(0);
  });

  it('falls back to the table without getWeekInfo', () => {
    delete localeProto.getWeekInfo;
    delete localeProto.weekInfo;

    expect(weekStartFor('en-US')).toBe(0);
    expect(weekStartFor('pt-BR')).toBe(0);
    expect(weekStartFor('ja')).toBe(0);
    expect(weekStartFor('fr-FR')).toBe(1);
  });

  it('fetches the same range the calendar renders, for every weekStartsOn', () => {
    for (const weekStartsOn of [0, 1, 2, 3, 4, 5, 6] as WeekDay[]) {
      for (const mode of ['week', 'month'] as const) {
        const range = getVisibleRange({
          date: '2026-12-08',
          mode,
          timeZone: 'America/New_York',
          weekStartsOn,
        });

        const first = new Date(range.start);
        const weekday = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          weekday: 'short',
        }).format(first);

        expect(weekday).toBe(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekStartsOn]);
      }
    }
  });
});

describe('hourCycleFor', () => {
  it('reads the 12- or 24-hour clock from the locale', () => {
    expect(hourCycleFor('en-US')).toBe('h12');
    expect(hourCycleFor('en-GB')).toBe('h23');
    expect(hourCycleFor('de-DE')).toBe('h23');
    expect(hourCycleFor('ja-JP')).toBe('h23');
  });
});

describe('formatEventTime', () => {
  const us = { locale: 'en-US', timeZone: 'America/New_York' };

  it('shares the meridiem and drops :00', () => {
    expect(formatEventTime('2026-12-08T14:00:00Z', '2026-12-08T14:30:00Z', us)).toBe('9 – 9:30a');
    expect(formatEventTime('2026-12-08T14:30:00Z', '2026-12-08T16:00:00Z', us)).toBe('9:30 – 11a');
  });

  it('writes each meridiem when the event crosses noon or midnight', () => {
    expect(formatEventTime('2026-12-08T16:00:00Z', '2026-12-08T18:00:00Z', us)).toBe('11a – 1p');
    expect(formatEventTime('2026-12-09T04:00:00Z', '2026-12-09T07:00:00Z', us)).toBe('11p – 2a');
  });

  it('writes the start alone when there is no end', () => {
    expect(formatEventTime('2026-12-08T14:30:00Z', undefined, us)).toBe('9:30a');
  });

  it('uses the 24-hour clock where the locale does', () => {
    const range = ['2026-12-08T08:00:00Z', '2026-12-08T08:30:00Z'] as const;

    expect(formatEventTime(...range, { locale: 'de-DE', timeZone: 'Europe/Berlin' })).toBe(
      '09:00 – 09:30',
    );

    expect(formatEventTime(...range, { locale: 'en-GB', timeZone: 'Europe/London' })).toBe(
      '08:00 – 08:30',
    );

    expect(formatEventTime(...range, { locale: 'ja-JP', timeZone: 'Asia/Tokyo' })).toBe(
      '17:00 – 17:30',
    );
  });

  it('names both zones on a fall-back day', () => {
    expect(formatEventTime('2026-11-01T05:30:00Z', '2026-11-01T06:15:00Z', us)).toBe(
      '1:30 EDT – 1:15 EST',
    );
  });

  it('handles a zone with a half-hour offset', () => {
    expect(
      formatEventTime('2026-12-08T03:30:00Z', '2026-12-08T04:00:00Z', {
        locale: 'en-US',
        timeZone: 'Asia/Kolkata',
      }),
    ).toBe('9 – 9:30a');
  });

  it('follows an explicit hour12 over the locale', () => {
    expect(
      formatEventTime('2026-12-08T14:00:00Z', '2026-12-08T14:30:00Z', { ...us, hour12: false }),
    ).toBe('09:00 – 09:30');
  });
});

describe('calendarTitle', () => {
  const week = (date: string, weekStartsOn: WeekDay = 0) =>
    getVisibleRange({ date, mode: 'week', timeZone: 'America/Los_Angeles', weekStartsOn });

  it.each([
    ['2026-12-09T20:00:00.000Z', 'Dec 6 – 12, 2026'],
    ['2026-12-05T20:00:00.000Z', 'Nov 29 – Dec 5, 2026'],
    ['2026-12-30T20:00:00.000Z', 'Dec 27, 2026 – Jan 2, 2027'],
  ])('titles the week of %s as %s', (date, title) => {
    expect(calendarTitle('week', week(date), 'en-US')).toBe(title);
  });

  it('titles a German week, a month and a day', () => {
    expect(calendarTitle('week', week('2026-12-09T20:00:00.000Z', 1), 'de-DE')).toBe(
      '7.–13. Dez. 2026',
    );

    const month = getVisibleRange({
      date: '2026-12-09T20:00:00.000Z',
      mode: 'month',
      timeZone: 'America/Los_Angeles',
    });

    expect(calendarTitle('month', month, 'en-US')).toBe('December 2026');

    const day = getVisibleRange({
      date: '2026-12-05T20:00:00.000Z',
      mode: 'day',
      timeZone: 'America/Los_Angeles',
    });

    expect(calendarTitle('day', day, 'en-US')).toBe('Saturday, December 5, 2026');
  });
});
