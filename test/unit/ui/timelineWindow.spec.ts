import { describe, expect, it } from 'vitest';

import {
  getTimelineBandState,
  toggleBand,
} from '../../../packages/ui/src/admin/views/Timeline/bands.js';
import { clampBandWidth } from '../../../packages/ui/src/timeline/bandWidth.js';
import { bandHeight } from '../../../packages/ui/src/timeline/trackGeometry.js';
import { isInWindow, stepScroll, visibleWindow } from '../../../packages/ui/src/timeline/window.js';

describe('timeline visible window (313)', () => {
  const viewport = { height: 600, label: 200, left: 1000, top: 2000, width: 800 };

  it('keeps rows within 64px above and below the screen', () => {
    const area = visibleWindow(viewport);
    const row = (top: number) => ({ bottom: top + 26, left: 1000, right: 1100, top });

    expect(isInWindow(area, row(2000 - 64 - 27))).toBe(false);
    expect(isInWindow(area, row(2000 - 64))).toBe(true);
    expect(isInWindow(area, row(2000 + 600 + 64))).toBe(true);
    expect(isInWindow(area, row(2000 + 600 + 64 + 51))).toBe(false);
  });

  it('keeps bars within a tenth of the track’s visible width of it', () => {
    const area = visibleWindow(viewport);
    const bar = (left: number, right: number) => ({ bottom: 2026, left, right, top: 2000 });
    const visibleTrack = 1000;
    const end = visibleTrack + 800 - 200;

    const margin = (800 - 200) / 10;

    expect(isInWindow(area, bar(0, visibleTrack - margin - 1))).toBe(false);
    expect(isInWindow(area, bar(0, visibleTrack - margin))).toBe(true);
    expect(isInWindow(area, bar(end + margin + 50, end + 400))).toBe(true);
    expect(isInWindow(area, bar(end + margin + 51, end + 400))).toBe(false);
  });

  it('covers the right edge of the visible track whatever the band column’s width', () => {
    const edge = (scrollLeft: number, width: number, label: number) => {
      const area = visibleWindow({
        height: 600,
        label,
        left: stepScroll(scrollLeft),
        top: 0,
        width,
      });

      const right = scrollLeft + width - label;

      return isInWindow(area, { bottom: 26, left: right - 4, right, top: 0 });
    };

    expect(edge(299, 1000, 200)).toBe(true);
    expect(edge(299, 1000, 480)).toBe(true);
    expect(edge(299, 390, 112)).toBe(true);
    expect(edge(0, 390, 112)).toBe(true);
  });

  it('counts a bar’s outside label as part of the bar', () => {
    const area = visibleWindow({ height: 600, label: 0, left: 0, top: 0, width: 800 });

    expect(isInWindow(area, { bottom: 26, left: -900, right: -81, top: 0 })).toBe(false);
    expect(isInWindow(area, { bottom: 26, left: -900, right: -70, top: 0 })).toBe(true);
  });

  it('draws everything until the scroll box has a size', () => {
    const area = visibleWindow({ height: 0, label: 200, left: 0, top: 0, width: 0 });

    expect(area).toBeUndefined();
    expect(isInWindow(area, { bottom: 99_999, left: 99_000, right: 99_999, top: 99_000 })).toBe(
      true,
    );
  });

  it('tracks scrolling in 50px steps, so a small scroll changes nothing', () => {
    expect(stepScroll(0)).toBe(0);
    expect(stepScroll(49)).toBe(0);
    expect(stepScroll(125)).toBe(100);
    expect(stepScroll(-30)).toBe(0);
  });
});

describe('timeline bands (312)', () => {
  it('folds to 32px, and an open band is its rows plus padding', () => {
    expect(bandHeight(4, true)).toBe(32);
    expect(bandHeight(0, false)).toBe(44);
    expect(bandHeight(3, false)).toBe(108);
  });

  it('keeps the band column between 160 and 480px', () => {
    expect(clampBandWidth(100)).toBe(160);
    expect(clampBandWidth(300.4)).toBe(300);
    expect(clampBandWidth(900)).toBe(480);
  });

  it('uses the view’s collapsed bands until the person chooses, then theirs, even none', () => {
    expect(getTimelineBandState(undefined, ['done'])).toEqual({ collapsed: ['done'] });
    expect(getTimelineBandState({ collapsed: [] }, ['done'])).toEqual({ collapsed: [] });
    expect(getTimelineBandState({ collapsed: ['a', 3 as never] }, ['done'])).toEqual({
      collapsed: ['a'],
    });
  });

  it('reads a saved band width, clamped, and drops a malformed one', () => {
    expect(getTimelineBandState({ bandWidth: 9000 })).toEqual({ bandWidth: 480, collapsed: [] });
    expect(getTimelineBandState({ bandWidth: 'wide' as never })).toEqual({ collapsed: [] });
  });

  it('folds and unfolds one band without touching the others', () => {
    expect(toggleBand(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(toggleBand(['a', 'b'], 'a', false)).toEqual(['b']);
    expect(toggleBand(['a'], 'a', true)).toEqual(['a']);
  });
});
