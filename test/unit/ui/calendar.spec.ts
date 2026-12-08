import { format } from 'date-fns';
import { describe, expect, it } from 'vitest';

import {
  expandToCells,
  getFloatingRange,
  getRangeDays,
  getVisibleRange,
  layoutLanes,
  snapTo,
  stepCalendarDate,
} from '../../../packages/ui/src/calendar/core/index.js';
import {
  createCalendarRange,
  getCalendarPointerPosition,
  isCalendarNoopDrop,
  moveCalendarEvent,
  resizeCalendarEvent,
  resolveCalendarDrop,
} from '../../../packages/ui/src/calendar/useCalendar.js';

describe('calendar core', () => {
  it('builds a DST-aware week range', () => {
    expect(
      getVisibleRange({
        date: '2026-03-11T12:00:00Z',
        mode: 'week',
        timeZone: 'America/New_York',
        weekStartsOn: 0,
      }),
    ).toEqual({
      start: '2026-03-08T00:00:00.000-05:00',
      end: '2026-03-15T00:00:00.000-04:00',
      timeZone: 'America/New_York',
    });
  });

  it('returns six complete weeks for a month', () => {
    expect(
      getVisibleRange({ date: '2026-09-15T12:00:00Z', mode: 'month', weekStartsOn: 1 }),
    ).toEqual({
      start: '2026-08-31T00:00:00.000+00:00',
      end: '2026-10-12T00:00:00.000+00:00',
      timeZone: 'UTC',
    });
  });

  it('keeps range days in the calendar timezone', () => {
    const range = getVisibleRange({ date: '2026-09-09T12:00:00Z', mode: 'month' });

    expect(getRangeDays(range, 2).map((day) => format(day, 'yyyy-MM-dd'))).toEqual([
      '2026-08-30',
      '2026-08-31',
    ]);
  });

  it("keeps the viewer's visible days for date-only values, as UTC midnights", () => {
    const range = getVisibleRange({
      date: '2026-09-06T05:00:00Z',
      mode: 'week',
      timeZone: 'America/Los_Angeles',
    });

    expect(getFloatingRange(range)).toEqual({
      end: '2026-09-06T00:00:00.000Z',
      start: '2026-08-30T00:00:00.000Z',
      timeZone: 'UTC',
    });
  });

  it('reads a yyyy-MM-dd date as that day in the calendar zone', () => {
    const range = getVisibleRange({
      date: '2026-09-06',
      mode: 'day',
      timeZone: 'America/Los_Angeles',
    });

    expect(range.start).toBe('2026-09-06T00:00:00.000-07:00');
  });

  it('snaps on the local clock in half-hour zones', () => {
    expect(snapTo('2026-09-07T05:40:00.000Z', 60, 'Asia/Kolkata')).toBe('2026-09-07T05:30:00.000Z');
  });

  it('expands and clips multi-day events into visible cells', () => {
    const range = getVisibleRange({ date: '2026-09-06T12:00:00Z', mode: 'week' });
    const cells = expandToCells(
      [{ id: 'a', start: '2026-09-05T20:00:00Z', end: '2026-09-08T06:00:00Z' }],
      range,
    );

    expect(
      cells.map(({ cell, endsAfterCell, startsBeforeCell }) => [
        cell,
        startsBeforeCell,
        endsAfterCell,
      ]),
    ).toEqual([
      ['2026-09-06', true, true],
      ['2026-09-07', true, true],
      ['2026-09-08', true, false],
    ]);
  });

  it('assigns the minimum lanes to overlap groups', () => {
    const lanes = layoutLanes([
      { id: 'a', start: '2026-09-06T11:00:00Z', end: '2026-09-06T12:00:00Z' },
      { id: 'b', start: '2026-09-06T11:15:00Z', end: '2026-09-06T12:15:00Z' },
      { id: 'c', start: '2026-09-06T12:00:00Z', end: '2026-09-06T13:00:00Z' },
      { id: 'd', start: '2026-09-06T14:00:00Z', end: '2026-09-06T15:00:00Z' },
    ]);

    expect(lanes.map(({ event, lane, laneCount }) => [event.id, lane, laneCount])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 2],
      ['d', 0, 1],
    ]);
  });

  it('snaps instants to the nearest interval', () => {
    expect(snapTo('2026-03-08T06:53:00Z', 15)).toBe('2026-03-08T07:00:00.000Z');
    expect(() => snapTo('2026-03-08T06:53:00Z', 0)).toThrow(RangeError);
  });
});

describe('useCalendar interactions', () => {
  const event = {
    end: '2026-09-06T11:30:00.000Z',
    id: 'a',
    start: '2026-09-06T10:00:00.000Z',
  };

  it('moves an event while preserving its duration', () => {
    expect(
      moveCalendarEvent(event, {
        end: '2026-09-07T15:30:00.000Z',
        key: '2026-09-07',
        kind: 'time',
        start: '2026-09-07T14:00:00.000Z',
      }),
    ).toEqual({
      end: '2026-09-07T15:30:00.000Z',
      event,
      start: '2026-09-07T14:00:00.000Z',
    });
  });

  const toDay = (key: string) => ({
    end: `${key}T07:00:00.000Z`,
    key,
    kind: 'day' as const,
    start: `${key}T07:00:00.000Z`,
  });

  const timeZone = 'America/Los_Angeles';

  it('keeps the local time of day when a day cell moves an event', () => {
    const meeting = { end: '2026-09-05T22:00:00.000Z', id: 'm', start: '2026-09-05T21:00:00.000Z' };

    expect(moveCalendarEvent(meeting, toDay('2026-09-10'), { timeZone })).toMatchObject({
      end: '2026-09-10T22:00:00.000Z',
      start: '2026-09-10T21:00:00.000Z',
    });
  });

  it('keeps the wall-clock hour when a day move crosses a DST change', () => {
    const meeting = { end: '2026-10-30T22:00:00.000Z', id: 'm', start: '2026-10-30T21:00:00.000Z' };

    expect(moveCalendarEvent(meeting, toDay('2026-11-03'), { timeZone })).toMatchObject({
      end: '2026-11-03T23:00:00.000Z',
      start: '2026-11-03T22:00:00.000Z',
    });
  });

  it('shifts a multi-day event by the days between the cell it left and the cell it landed in', () => {
    const trip = { end: '2026-09-08T18:00:00.000Z', id: 't', start: '2026-09-06T17:00:00.000Z' };

    expect(
      moveCalendarEvent(trip, toDay('2026-09-09'), { from: '2026-09-08', timeZone }),
    ).toMatchObject({ end: '2026-09-09T18:00:00.000Z', start: '2026-09-07T17:00:00.000Z' });
    expect(isCalendarNoopDrop(trip, toDay('2026-09-08'), { from: '2026-09-08', timeZone })).toBe(
      true,
    );
  });

  it('moves a date-only value to noon UTC on the target day', () => {
    expect(
      moveCalendarEvent({ id: 'd', start: '2026-09-07T00:00:00.000Z' }, toDay('2026-09-10'), {
        dateOnly: true,
      }),
    ).toMatchObject({ end: '2026-09-10T12:00:00.000Z', start: '2026-09-10T12:00:00.000Z' });
  });

  it('moves a date-only value dropped on a time slot to noon UTC on that day', () => {
    expect(
      moveCalendarEvent(
        { id: 'd', start: '2026-09-07T12:00:00.000Z' },
        {
          end: '2026-09-10T15:00:00.000Z',
          key: '2026-09-10',
          kind: 'time',
          start: '2026-09-10T14:30:00.000Z',
        },
        { dateOnly: true },
      ),
    ).toMatchObject({ end: '2026-09-10T12:00:00.000Z', start: '2026-09-10T12:00:00.000Z' });
  });

  it('resizes and creates on the local clock in half-hour zones', () => {
    const kolkata = { end: '2026-09-07T04:30:00.000Z', id: 'k', start: '2026-09-07T03:30:00.000Z' };

    expect(
      resizeCalendarEvent({
        edge: 'end',
        event: kolkata,
        instant: '2026-09-07T05:30:00.000Z',
        snap: 60,
        timeZone: 'Asia/Kolkata',
      }).end,
    ).toBe('2026-09-07T05:30:00.000Z');
    expect(
      createCalendarRange(
        '2026-09-07T03:30:00.000Z',
        '2026-09-07T04:30:00.000Z',
        60,
        'Asia/Kolkata',
      ),
    ).toEqual({ end: '2026-09-07T04:30:00.000Z', start: '2026-09-07T03:30:00.000Z' });
  });

  it('moves an event with no end as a point in time', () => {
    expect(
      moveCalendarEvent({ id: 'p', start: '2026-09-05T21:00:00.000Z' }, toDay('2026-09-06'), {
        timeZone,
      }),
    ).toMatchObject({ end: '2026-09-06T21:00:00.000Z', start: '2026-09-06T21:00:00.000Z' });
  });

  it('clamps resize to one snapped interval', () => {
    expect(
      resizeCalendarEvent({
        edge: 'start',
        event,
        instant: '2026-09-06T12:00:00.000Z',
        snap: 30,
      }),
    ).toEqual({
      end: event.end,
      event,
      start: '2026-09-06T11:00:00.000Z',
    });
    expect(
      resizeCalendarEvent({
        edge: 'end',
        event,
        instant: '2026-09-06T09:00:00.000Z',
        snap: 30,
      }).end,
    ).toBe('2026-09-06T10:30:00.000Z');
  });

  it('creates a snapped range in either pointer direction', () => {
    expect(createCalendarRange('2026-09-06T11:08:00.000Z', '2026-09-06T10:06:00.000Z', 15)).toEqual(
      {
        end: '2026-09-06T11:15:00.000Z',
        start: '2026-09-06T10:00:00.000Z',
      },
    );
  });

  it('treats the source slot as a no-op', () => {
    expect(
      isCalendarNoopDrop(event, {
        end: event.end,
        key: '2026-09-06',
        kind: 'time',
        start: event.start,
      }),
    ).toBe(true);
    expect(
      isCalendarNoopDrop(event, {
        end: '2026-09-06T12:00:00.000Z',
        key: '2026-09-06',
        kind: 'time',
        start: '2026-09-06T10:30:00.000Z',
      }),
    ).toBe(false);
    expect(isCalendarNoopDrop(event, toDay('2026-09-06'), { timeZone })).toBe(true);
    expect(isCalendarNoopDrop(event, toDay('2026-09-07'), { timeZone })).toBe(false);
  });

  it('resolves a drop from the final drag event without a prior placement', () => {
    const point = getCalendarPointerPosition({
      activatorEvent: { clientX: 10, clientY: 20 } as PointerEvent,
      delta: { x: 30, y: 40 },
    });

    expect(
      resolveCalendarDrop(
        {
          slotAt: (clientX, clientY) => ({
            end: '2026-09-10T00:30:00.000Z',
            key: `${clientX}:${clientY}`,
            kind: 'time',
            start: '2026-09-10T00:00:00.000Z',
          }),
        },
        point,
      ),
    ).toEqual({
      end: '2026-09-10T00:30:00.000Z',
      key: '40:60',
      kind: 'time',
      start: '2026-09-10T00:00:00.000Z',
    });
  });

  it('skips an event that ends exactly at the first visible local midnight', () => {
    const range = getVisibleRange({ date: '2026-03-08', mode: 'week', timeZone });
    const late = { end: '2026-03-08T08:00:00.000Z', id: 'late', start: '2026-03-08T06:00:00.000Z' };

    expect(expandToCells([late], range)).toEqual([]);
  });

  it('keeps a timed end on a move when only the start is date-only', () => {
    const event = { end: '2026-09-08T18:30:00.000Z', id: 'c', start: '2026-09-07T12:00:00.000Z' };

    expect(
      moveCalendarEvent(event, toDay('2026-09-09'), {
        dateOnly: true,
        from: '2026-09-07',
        timeZone: 'UTC',
      }),
    ).toEqual({ end: '2026-09-10T18:30:00.000Z', event, start: '2026-09-09T12:00:00.000Z' });
  });
});

describe('stepCalendarDate', () => {
  it('pages a day, a week or a month in the calendar time zone', () => {
    const date = '2026-09-08T21:30:00.000Z';
    const timeZone = 'America/Los_Angeles';

    expect(stepCalendarDate({ date, direction: 1, mode: 'day', timeZone })).toBe(
      '2026-09-09T21:30:00.000Z',
    );
    expect(stepCalendarDate({ date, direction: -1, mode: 'week', timeZone })).toBe(
      '2026-09-01T21:30:00.000Z',
    );
    expect(stepCalendarDate({ date, direction: 1, mode: 'month', timeZone })).toBe(
      '2026-10-08T21:30:00.000Z',
    );
  });
});
