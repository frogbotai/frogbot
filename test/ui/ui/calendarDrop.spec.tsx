import { afterEach, describe, expect, it, vi } from 'vitest';

import { dayKey } from '../../../packages/ui/src/calendar/core/index.js';
import { locateCalendarDrop } from '../../../packages/ui/src/calendar/locateDrop.js';

const options = { defaultDuration: 30, snap: 15, timeZone: 'America/Los_Angeles' };

function under(...elements: Element[]) {
  Object.defineProperty(document, 'elementsFromPoint', {
    configurable: true,
    value: () => elements,
  });
}

function column(day: string) {
  const element = document.createElement('div');

  element.dataset.calendarTimeDay = day;

  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    bottom: 1440,
    height: 1440,
    left: 0,
    right: 100,
    top: 0,
    width: 100,
    x: 0,
    y: 0,
  } as DOMRect);

  return element;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('calendar drop spot (116 rule 4)', () => {
  it('a time slot starts at the snapped wall time under the pointer, for the default length', () => {
    under(document.createElement('span'), column('2026-09-08'));

    expect(locateCalendarDrop({ x: 10, y: 10 * 60 + 9 }, options)).toEqual({
      end: '2026-09-08T17:45:00.000Z',
      start: '2026-09-08T17:15:00.000Z',
    });
  });

  it('a month or all-day cell under an event chip takes the whole day, noon UTC when date-only', () => {
    const cell = document.createElement('div');

    cell.dataset.calendarDay = '2026-09-17';
    under(document.createElement('button'), cell);

    expect(locateCalendarDrop({ x: 0, y: 0 }, options)).toEqual({
      cell,
      end: '2026-09-18T07:00:00.000Z',
      start: '2026-09-17T07:00:00.000Z',
    });
    expect(
      locateCalendarDrop({ x: 0, y: 0 }, { ...options, dateOnly: true, endDateOnly: true }),
    ).toMatchObject({ end: '2026-09-17T12:00:00.000Z', start: '2026-09-17T12:00:00.000Z' });
  });

  it('a date-only field dropped on a time slot takes that day, outlined in the all-day row', () => {
    const cell = document.createElement('div');

    cell.dataset.calendarDay = '2026-09-08';
    document.body.append(cell);
    under(column('2026-09-08'));

    expect(
      locateCalendarDrop({ x: 10, y: 600 }, { ...options, dateOnly: true, endDateOnly: true }),
    ).toEqual({ cell, end: '2026-09-08T12:00:00.000Z', start: '2026-09-08T12:00:00.000Z' });

    cell.remove();
  });

  it('off the grid, such as over the header, is no spot', () => {
    under(document.createElement('header'));

    expect(locateCalendarDrop({ x: 0, y: 0 }, options)).toBeUndefined();
  });

  it('a drop in the last slot of a day starts that day, not at 00:00 the next', () => {
    under(column('2026-09-08'));

    expect(locateCalendarDrop({ x: 10, y: 1439 }, options)).toEqual({
      end: '2026-09-09T07:15:00.000Z',
      start: '2026-09-09T06:45:00.000Z',
    });
  });

  it('on the spring-forward day a drop lasts the default length and starts that day', () => {
    under(column('2026-03-08'));

    const spot = locateCalendarDrop({ x: 10, y: 2 * 60 + 20 }, options);

    expect(spot && dayKey(Date.parse(spot.start), options.timeZone)).toBe('2026-03-08');
    expect(spot && Date.parse(spot.end) - Date.parse(spot.start)).toBe(30 * 60_000);
  });

  it('on the fall-back day a drop at 01:40 lasts the default length', () => {
    under(column('2026-11-01'));

    const spot = locateCalendarDrop({ x: 10, y: 60 + 40 }, options);

    expect(spot && Date.parse(spot.end) - Date.parse(spot.start)).toBe(30 * 60_000);
  });

  it('a 60-minute default at 10:00 gives 10:00 to 11:00', () => {
    under(column('2026-09-08'));

    expect(locateCalendarDrop({ x: 10, y: 600 }, { ...options, defaultDuration: 60 })).toEqual({
      end: '2026-09-08T18:00:00.000Z',
      start: '2026-09-08T17:00:00.000Z',
    });
  });
});
