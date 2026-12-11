import { describe, expect, it } from 'vitest';

import {
  calendarUndoTarget,
  timelineUndoTarget,
} from '../../../../../packages/ui/src/admin/views/undo/undoTarget';

const timeZone = 'America/Los_Angeles';

describe('calendarUndoTarget', () => {
  it('names the day and both times of a timed event', () => {
    expect(
      calendarUndoTarget({
        dateOnly: false,
        end: '2026-06-17T19:00:00.000Z',
        locale: 'en-US',
        start: '2026-06-17T17:00:00.000Z',
        timeZone,
      }),
    ).toBe('Wed, Jun 17, 10a – 12p');
  });

  it('names both days of a timed event that ends on another day', () => {
    expect(
      calendarUndoTarget({
        dateOnly: false,
        end: '2026-06-18T17:00:00.000Z',
        locale: 'en-US',
        start: '2026-06-17T17:00:00.000Z',
        timeZone,
      }),
    ).toBe('Wed, Jun 17, 10:00 AM – Thu, Jun 18, 10:00 AM');
  });

  it('names the day alone for a one-day all-day item, and both days for a longer one', () => {
    const allDay = { dateOnly: true, locale: 'en-US', timeZone };

    expect(calendarUndoTarget({ ...allDay, start: '2026-06-17T12:00:00.000Z' })).toBe(
      'Wed, Jun 17',
    );
    expect(
      calendarUndoTarget({
        ...allDay,
        end: '2026-06-17T12:00:00.000Z',
        start: '2026-06-17T12:00:00.000Z',
      }),
    ).toBe('Wed, Jun 17');
    expect(
      calendarUndoTarget({
        ...allDay,
        end: '2026-06-19T12:00:00.000Z',
        start: '2026-06-17T12:00:00.000Z',
      }),
    ).toBe('Wed, Jun 17 – Fri, Jun 19');
  });
});

describe('timelineUndoTarget', () => {
  const now = new Date('2026-06-15T19:00:00.000Z');

  it('names the range without the year inside the current year', () => {
    expect(
      timelineUndoTarget(
        { end: '2026-06-26T12:00:00.000Z', start: '2026-06-19T12:00:00.000Z' },
        { locale: 'en-US', now, timeZone },
      ),
    ).toBe('Jun 19 – Jun 26');
  });

  it('adds the year when either end falls in another year', () => {
    expect(
      timelineUndoTarget(
        { end: '2027-01-08T12:00:00.000Z', start: '2026-12-28T12:00:00.000Z' },
        { locale: 'en-US', now, timeZone },
      ),
    ).toBe('Dec 28, 2026 – Jan 8, 2027');
  });

  it('names one day once', () => {
    expect(
      timelineUndoTarget(
        { end: '2026-06-19T12:00:00.000Z', start: '2026-06-19T12:00:00.000Z' },
        { locale: 'en-US', now, timeZone },
      ),
    ).toBe('Jun 19');
    expect(
      timelineUndoTarget({ start: '2026-06-19T12:00:00.000Z' }, { locale: 'en-US', now, timeZone }),
    ).toBe('Jun 19');
    expect(
      timelineUndoTarget({ end: '2026-06-19T12:00:00.000Z' }, { locale: 'en-US', now, timeZone }),
    ).toBe('Jun 19');
  });
});
