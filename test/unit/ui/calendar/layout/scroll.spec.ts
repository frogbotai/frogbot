import { describe, expect, it } from 'vitest';

import {
  clampHourHeight,
  hourPx,
  initialScrollTop,
  isNearNow,
  stepZoom,
} from '../../../../../packages/ui/src/calendar/core/layout/scroll';

describe('initialScrollTop', () => {
  it.each([
    ['not today, earliest event 07:00', { firstEventMinutes: 420 }, 312],
    ['not today, no events', {}, 360],
    ['not today, first event after work starts', { firstEventMinutes: 600 }, 360],
    ['not today, work starts at 9', { workStart: 9 }, 408],
    ['today at 14:00', { nowMinutes: 840 }, 472],
    ['today at 01:00', { nowMinutes: 60 }, 0],
    ['today at 23:50', { nowMinutes: 1430 }, 48 * 24 - 600],
  ])('%s', (_, options, expected) => {
    expect(initialScrollTop({ hourPx: 48, visibleHeight: 600, ...options })).toBe(expected);
  });
});

describe('hourPx', () => {
  it.each([
    [{ availableHeight: 600 }, 48],
    [{ availableHeight: 1440 }, 60],
    [{ availableHeight: 600, zoom: -4 }, 25],
    [{ availableHeight: 600, zoom: 20 }, 160],
    [{ availableHeight: 600, hourHeight: 64 }, 64],
    [{ availableHeight: 1920, hourHeight: 64 }, 80],
    [{ availableHeight: 600, hourHeight: 200 }, 160],
  ])('%o → %i', (options, expected) => {
    expect(hourPx(options)).toBe(expected);
  });

  it('clamps the configured height', () => {
    expect([clampHourHeight(200), clampHourHeight(10), clampHourHeight(undefined)]).toEqual([
      160, 24, 48,
    ]);
  });
});

describe('stepZoom', () => {
  it('grows the hours on the first step even on a tall grid', () => {
    const options = { availableHeight: 1440 };
    const zoom = stepZoom(0, 1, options);

    expect(hourPx({ ...options, zoom })).toBeGreaterThan(60);
  });

  it('twice from 48 gives 64, and 0 resets', () => {
    const options = { availableHeight: 600 };
    const twice = stepZoom(stepZoom(0, 1, options), 1, options);

    expect(hourPx({ ...options, zoom: twice })).toBe(64);
    expect(stepZoom(twice, 0, options)).toBe(0);
  });

  it('stays put at a bound', () => {
    const options = { availableHeight: 600 };

    expect(stepZoom(14, 1, options)).toBe(14);
    expect(stepZoom(-3, -1, options)).toBe(-3);
  });
});

describe('isNearNow', () => {
  it.each([
    [10, 590, true],
    [9, 590, false],
    [10, 585, true],
    [10, 584, false],
    [1, 5, false],
  ])('hour %i at minute %i → %s', (hour, now, expected) => {
    expect(isNearNow(hour, now)).toBe(expected);
  });

  it('hides nothing when today is not shown', () => {
    expect(isNearNow(10, null)).toBe(false);
  });
});
