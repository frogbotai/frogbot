import { describe, expect, it } from 'vitest';

import {
  clickRange,
  createDraft,
  formatDuration,
  isDrag,
  moveStart,
  snapStep,
} from '../../../../packages/ui/src/calendar/core/gesture.js';
import { snapWall, wallTimeToInstant } from '../../../../packages/ui/src/calendar/core/index.js';
import {
  createCalendarDay,
  resizeCalendarEvent,
} from '../../../../packages/ui/src/calendar/useCalendar.js';

const NY = 'America/New_York';
const at = (day: string, hh: number, mm = 0, zone = NY) =>
  wallTimeToInstant(day, hh * 60 + mm, zone);

const iso = (instant: number) => new Date(instant).toISOString();
const DAY = '2026-12-09';
const MIN = 60_000;

describe('calendar gestures (§6, §7, §8.2)', () => {
  it('§7 tests 1–2: a press that moves 3 px is a click; 6 px is a drag', () => {
    expect(isDrag({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(false);
    expect(isDrag({ x: 0, y: 0 }, { x: 2, y: 2 })).toBe(false);
    expect(isDrag({ x: 0, y: 0 }, { x: 0, y: 6 })).toBe(true);
  });

  it('Alt snaps to 5 minutes and Shift to 60, else the calendar step', () => {
    expect(snapStep(15, { alt: false, shift: false })).toBe(15);
    expect(snapStep(15, { alt: true, shift: false })).toBe(5);
    expect(snapStep(15, { alt: false, shift: true })).toBe(60);
  });

  it('dragging from 9:00 to 10:30 drafts 9:00–10:30', () => {
    const draft = createDraft({
      anchor: at(DAY, 9),
      day: DAY,
      pointer: at(DAY, 10, 30),
      step: 15,
      timeZone: NY,
    });

    expect(draft).toEqual({ end: at(DAY, 10, 30), start: at(DAY, 9) });
  });

  it('dragging up from 11:00 to 9:30 gives 9:30–11:00, and 09:00 up to 08:20 gives 08:15–09:00', () => {
    expect(
      createDraft({
        anchor: at(DAY, 11),
        day: DAY,
        pointer: at(DAY, 9, 30),
        step: 15,
        timeZone: NY,
      }),
    ).toEqual({ end: at(DAY, 11), start: at(DAY, 9, 30) });

    expect(
      createDraft({
        anchor: at(DAY, 9),
        day: DAY,
        pointer: at(DAY, 8, 20),
        step: 15,
        timeZone: NY,
      }),
    ).toEqual({ end: at(DAY, 9), start: at(DAY, 8, 15) });
  });

  it('a draft is never shorter than one step and stays inside its day', () => {
    const tiny = createDraft({
      anchor: at(DAY, 9),
      day: DAY,
      pointer: at(DAY, 9, 2),
      step: 15,
      timeZone: NY,
    });

    expect(tiny.end - tiny.start).toBe(15 * MIN);

    const late = createDraft({
      anchor: at(DAY, 23, 50),
      day: DAY,
      pointer: at('2026-12-10', 2),
      step: 15,
      timeZone: NY,
    });

    expect(iso(late.end)).toBe(iso(at('2026-12-10', 0)));
    expect(iso(late.start)).toBe(iso(at(DAY, 23, 45)));
  });

  it('a click at 9:50 with snap 15 creates 9:45–10:15, and snap does not change the length', () => {
    for (const step of [15, 30, 60]) {
      const range = clickRange({ at: at(DAY, 9, 50), duration: 30, step, timeZone: NY });

      expect(range.end - range.start).toBe(30 * MIN);
    }

    expect(clickRange({ at: at(DAY, 9, 50), duration: 30, step: 15, timeZone: NY })).toEqual({
      end: at(DAY, 10, 15),
      start: at(DAY, 9, 45),
    });

    expect(clickRange({ at: at(DAY, 9, 50), duration: 60, step: 30, timeZone: NY }).start).toBe(
      at(DAY, 10),
    );
  });

  it('a click at 2:30 AM on the spring-forward day creates at 3:30 AM', () => {
    const pointer = wallTimeToInstant('2026-03-08', 150, NY);
    const range = clickRange({ at: pointer, duration: 30, step: 15, timeZone: NY });

    expect(iso(range.start)).toBe('2026-03-08T07:30:00.000Z');
    expect(iso(range.end)).toBe('2026-03-08T08:00:00.000Z');
  });

  it('§8.2 test 1: moving 10:00–11:00 grabbed at 10:30 to 12:00 starts at 11:30', () => {
    const grab = at(DAY, 10, 30) - at(DAY, 10);

    expect(moveStart({ grab, pointer: at(DAY, 12), step: 15, timeZone: NY })).toBe(at(DAY, 11, 30));
  });

  it("§8.2 test 2: the same grab at 10:30 in the next day's column starts at 10:00 that day", () => {
    const grab = at(DAY, 10, 30) - at(DAY, 10);

    expect(moveStart({ grab, pointer: at('2026-12-10', 10, 30), step: 15, timeZone: NY })).toBe(
      at('2026-12-10', 10),
    );
  });

  it('§8.2 test 3: resizing the end of 10:00–11:00 up to 09:40 clamps to 10:00–10:15', () => {
    const change = resizeCalendarEvent({
      edge: 'end',
      event: { end: iso(at(DAY, 11)), id: 'a', start: iso(at(DAY, 10)) },
      instant: iso(at(DAY, 9, 40)),
      snap: 15,
      timeZone: NY,
    });

    expect(change).toMatchObject({ end: iso(at(DAY, 10, 15)), start: iso(at(DAY, 10)) });
  });

  it('§8.2 test 6: on the spring-forward day, 01:00–01:30 dragged to wall 04:00 lands at 04:00', () => {
    const day = '2026-03-08';
    const grab = 0;

    expect(iso(moveStart({ grab, pointer: at(day, 4), step: 15, timeZone: NY }))).toBe(
      '2026-03-08T08:00:00.000Z',
    );
  });

  it('§6: snapWall rounds in wall minutes of the display zone', () => {
    const snap = (hh: number, mm: number, step: number, seconds = 0) =>
      snapWall(at(DAY, hh, mm) + seconds * 1_000, NY, step);

    expect(snap(10, 7, 15)).toBe(at(DAY, 10));
    expect(snap(10, 7, 15, 30)).toBe(at(DAY, 10, 15));
    expect(snap(10, 8, 5)).toBe(at(DAY, 10, 10));
    expect(snap(10, 29, 60)).toBe(at(DAY, 10));
    expect(snap(10, 30, 60)).toBe(at(DAY, 11));
    expect(snap(23, 53, 15)).toBe(at('2026-12-10', 0));
    expect(iso(snapWall(at('2026-03-08', 1, 50) + 30 * MIN, NY, 15))).toBe(
      '2026-03-08T07:15:00.000Z',
    );
  });

  it('§6: on the fall-back day an instant in the repeated hour snaps on its own offset', () => {
    expect(iso(snapWall(Date.parse('2026-11-01T06:20:00.000Z'), NY, 15))).toBe(
      '2026-11-01T06:15:00.000Z',
    );
    expect(iso(snapWall(Date.parse('2026-11-01T05:20:00.000Z'), NY, 15))).toBe(
      '2026-11-01T05:15:00.000Z',
    );

    const pointer = Date.parse('2026-11-01T06:30:00.000Z');

    expect(moveStart({ grab: 0, pointer, step: 15, timeZone: NY })).toBe(pointer);
  });

  it('a click never creates less than one snap step', () => {
    const range = clickRange({ at: at(DAY, 9), duration: 5, step: 15, timeZone: NY });

    expect(range.end - range.start).toBe(15 * MIN);
  });

  it('a half-hour zone snaps to its own quarter hours', () => {
    const kolkata = 'Asia/Kolkata';

    expect(snapWall(at(DAY, 10, 7, kolkata), kolkata, 15)).toBe(at(DAY, 10, 0, kolkata));
  });

  it('a click on a month or all-day cell creates the whole day, or noon for date-only values', () => {
    expect(createCalendarDay('2026-12-16', NY)).toEqual({
      end: '2026-12-17T05:00:00.000Z',
      start: '2026-12-16T05:00:00.000Z',
    });

    expect(createCalendarDay('2026-12-16', NY, { dateOnly: true, endDateOnly: true })).toEqual({
      end: '2026-12-16T12:00:00.000Z',
      start: '2026-12-16T12:00:00.000Z',
    });
  });

  it('says durations the way people do', () => {
    expect(formatDuration(30 * MIN)).toBe('30 m');
    expect(formatDuration(60 * MIN)).toBe('1 h');
    expect(formatDuration(90 * MIN)).toBe('1 h 30 m');
  });
});
