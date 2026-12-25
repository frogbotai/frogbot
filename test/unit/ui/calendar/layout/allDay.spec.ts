import { describe, expect, it } from 'vitest';

import { getVisibleRange, toDayItems } from '../../../../../packages/ui/src/calendar/core/index';
import {
  allDayHeight,
  type DayItem,
  layoutWeekRow,
  packRows,
  type WeekRowLayout,
} from '../../../../../packages/ui/src/calendar/core/layout/allDay';
import { isAllDayEvent } from '../../../../../packages/ui/src/calendar/useCalendar';

const day = (id: string, first: number, last = first): DayItem => ({ first, id, last });

type Fixture = { items: DayItem[]; key: string; nav?: boolean };

const fixtures: Fixture[] = [
  { items: [day('sprint', 2, 4), day('payroll', 3)], key: 'three-day' },
  {
    items: [day('summit', -3, 2), day('kickoff', 1, 3), day('release', 5)],
    key: 'week-boundary',
  },
  {
    items: [day('holiday', -11, 12), day('q4', -5, 4), day('freeze', 8, 10), day('party', 11)],
    key: 'month-span',
  },
  {
    items: [...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => day(id, 1, 5)), day('i', 3)],
    key: 'crowded',
  },
  {
    items: [day('A', 1, 3), day('D', 1), day('B', 2, 4), day('C', 4, 5), day('E', 3), day('F', 6)],
    key: 'mix',
  },
  { items: [day('recharge', 1), day('freeze', 3), day('trip', 5, 7)], key: 'midnight' },
  { items: [day('c', 2, 4), day('a', 2, 4), day('b', 2, 4)], key: 'twins' },
  {
    items: [day('exp', 1, 2), day('pay', 2), day('bday', 2), day('qe', 2, 3)],
    key: 'last-day',
  },
  {
    items: [
      day('z', -2, 2),
      day('a', 1, 10),
      day('b', 3, 12),
      day('d', 4),
      day('c', 6, 8),
      day('e', 8, 11),
    ],
    key: 'next-week',
    nav: true,
  },
  {
    items: [day('plan', 1, 3), day('ship', 4), day('rel', 5, 8), day('hack', 6), day('retro', 9)],
    key: 'weekends-hidden',
    nav: true,
  },
  {
    items: [day('lisbon', 1, 4), day('audit', 2, 5), day('hire', 0, 6), day('pay', 3)],
    key: 'month-busy',
  },
  { items: [day('off', 0, 1), day('mig', 0), day('oncall', -1, 0)], key: 'dst' },
  {
    items: [day('hol', 3), day('offsite', 3, 4), day('freeze', 3), day('hackathon', 3, 4)],
    key: 'allday-vs-24h',
  },
];

const caps = [
  { cap: 4, label: 'desktop' },
  { cap: 3, label: 'phone' },
];

const covers = (start: number, span: number, col: number) => col >= start && col < start + span;

function onDay(items: DayItem[], at: number) {
  return items.filter((item) => item.first <= at && at <= item.last);
}

function expectInvariants(items: DayItem[], layout: WeekRowLayout, weekStart: number, cap: number) {
  const cells = new Set<string>();

  for (const bar of layout.bars) {
    for (let col = bar.startCol; col < bar.startCol + bar.span; col++) {
      const key = `${bar.row}|${col}`;

      expect(cells.has(key), `I1: ${bar.id} shares row ${bar.row} on col ${col}`).toBe(false);

      cells.add(key);
      const item = items.find(({ id }) => id === bar.id)!;

      expect(item.first <= weekStart + col && weekStart + col <= item.last).toBe(true);
    }

    expect(bar.row < cap, `I6: ${bar.id} in row ${bar.row}`).toBe(true);
  }

  for (const more of layout.more) {
    expect(cells.has(`${more.row}|${more.col}`), 'I1: "+N" sits on a bar').toBe(false);
  }

  for (const id of new Set(layout.bars.map((bar) => bar.id))) {
    const runs = layout.bars.filter((bar) => bar.id === id).sort((a, b) => a.startCol - b.startCol);

    expect(new Set(runs.map((run) => run.row)).size, `I2: ${id} changes row`).toBe(1);

    for (let index = 1; index < runs.length; index++) {
      expect(runs[index].startCol, `I2: ${id} is split with nothing hidden`).toBeGreaterThan(
        runs[index - 1].startCol + runs[index - 1].span,
      );
    }
  }

  for (let col = 0; col < 7; col++) {
    const there = onDay(items, weekStart + col);
    const hidden = there.filter(
      ({ id }) => !layout.bars.some((bar) => bar.id === id && covers(bar.startCol, bar.span, col)),
    );

    const more = layout.more.find((entry) => entry.col === col);

    expect(more?.ids.sort() ?? [], `I4/I7: col ${col}`).toEqual(hidden.map(({ id }) => id).sort());
  }

  for (const bar of layout.bars) {
    const item = items.find(({ id }) => id === bar.id)!;

    if (bar.startCol === 0 && item.first < weekStart) {
      expect(bar.clippedLeft, `I5: ${bar.id} keeps its title at the left edge`).toBe(true);
    }
  }
}

function shuffles<T>(items: T[]): T[][] {
  return [items, [...items].reverse(), [...items.slice(1), items[0]], [...items].sort(() => 0)];
}

describe('packRows and layoutWeekRow', () => {
  describe.each(caps)('on $label', ({ cap }) => {
    it.each(fixtures)('$key keeps the invariants', ({ items, nav }) => {
      const rows = packRows(items);

      for (const weekStart of nav ? [0, 7] : [0]) {
        expectInvariants(items, layoutWeekRow(items, rows, { cap, weekStart }), weekStart, cap);
      }

      for (const order of shuffles(items)) {
        expect(packRows(order), 'I3: fetch order').toEqual(rows);
      }
    });
  });

  it('packs Notion §3 test 1 into two rows', () => {
    const rows = packRows([day('A', 1, 3), day('D', 1), day('B', 2, 4), day('C', 4, 5)]);

    expect(Object.fromEntries(rows)).toEqual({ A: 0, B: 1, C: 0, D: 1 });
  });

  it('counts a bar’s last day as overlapping', () => {
    const rows = packRows(fixtures.find(({ key }) => key === 'last-day')!.items);

    expect(new Set([rows.get('exp'), rows.get('pay'), rows.get('bday'), rows.get('qe')]).size).toBe(
      4,
    );
  });

  it('keeps rows in their order after next week', () => {
    const { items } = fixtures.find(({ key }) => key === 'next-week')!;
    const rows = packRows(items);
    const rowsIn = (weekStart: number) =>
      Object.fromEntries(
        layoutWeekRow(items, rows, { weekStart }).bars.map((bar) => [bar.id, bar.row]),
      );

    const before = rowsIn(0);
    const after = rowsIn(7);

    expect(Math.sign(after.a - after.b)).toBe(Math.sign(before.a - before.b));
    expect(after.a).toBeLessThanOrEqual(before.a);
    expect(after.b).toBeLessThanOrEqual(before.b);
  });

  it('closes up rows that are empty in a week', () => {
    const items = [day('long', -7, -1), day('next', 0, 2), day('mid', -3, 1)];
    const layout = layoutWeekRow(items, packRows(items), { weekStart: 0 });

    expect(Math.min(...layout.bars.map((bar) => bar.row))).toBe(0);
    expect(layout.rows).toBe(2);
  });

  it('draws one bar per week row with notches where it goes on', () => {
    const { items } = fixtures.find(({ key }) => key === 'month-span')!;
    const rows = packRows(items);
    const holiday = (weekStart: number) =>
      layoutWeekRow(items, rows, { weekStart }).bars.filter((bar) => bar.id === 'holiday');

    expect(holiday(0)).toEqual([
      expect.objectContaining({ clippedLeft: true, clippedRight: true, span: 7, startCol: 0 }),
    ]);

    expect(holiday(7)).toEqual([
      expect.objectContaining({ clippedLeft: true, clippedRight: false, span: 6, startCol: 0 }),
    ]);
  });

  it('shows three rows and an exact +N on each crowded day', () => {
    const { items } = fixtures.find(({ key }) => key === 'crowded')!;
    const layout = layoutWeekRow(items, packRows(items), { cap: 4, weekStart: 0 });

    expect(layout.rows).toBe(4);
    expect(layout.more.map(({ col, ids, row }) => [col, ids.length, row])).toEqual([
      [1, 5, 3],
      [2, 5, 3],
      [3, 6, 3],
      [4, 5, 3],
      [5, 5, 3],
    ]);
  });

  it('shows a bar in row 4 on a quiet day as a +1', () => {
    const items = [...['a', 'b', 'c', 'd'].map((id) => day(id, 1, 2)), day('late', 2, 4)];

    const layout = layoutWeekRow(items, packRows(items), { cap: 4, weekStart: 0 });

    expect(layout.bars.some(({ id }) => id === 'late')).toBe(false);
    expect(layout.more.map(({ col, ids }) => [col, ids])).toEqual([
      [2, ['d', 'late']],
      [3, ['late']],
      [4, ['late']],
    ]);
  });

  it('never hides the selected record', () => {
    const { items } = fixtures.find(({ key }) => key === 'crowded')!;
    const layout = layoutWeekRow(items, packRows(items), {
      cap: 4,
      selectedId: 'h',
      weekStart: 0,
    });

    expect(layout.bars.filter(({ id }) => id === 'h')).toEqual([
      expect.objectContaining({ row: 2, span: 5, startCol: 1 }),
    ]);

    expect(layout.bars.some(({ id }) => id === 'c')).toBe(false);
    expect(layout.more.every(({ ids }) => !ids.includes('h') && ids.includes('c'))).toBe(true);
  });

  it('lets an expanded row show every row', () => {
    const { items } = fixtures.find(({ key }) => key === 'crowded')!;
    const layout = layoutWeekRow(items, packRows(items), { weekStart: 0 });

    expect(layout.more).toEqual([]);
    expect(layout.rows).toBe(9);
  });
});

describe('allDayHeight', () => {
  it.each([
    [0, 26],
    [2, 48],
    [4, 92],
    [9, 92],
  ])('%i rows take %i px', (rows, px) => {
    expect(allDayHeight(rows)).toBe(px);
  });

  it('caps at 3 rows on a narrow calendar and grows when expanded', () => {
    expect(allDayHeight(9, { cap: 3 })).toBe(70);
    expect(allDayHeight(9, { expanded: true })).toBe(202);
  });
});

describe('classifying timed events', () => {
  const timeZone = 'America/New_York';

  it.each([
    ['24 h noon to noon', '2026-12-10T17:00:00.000Z', '2026-12-11T17:00:00.000Z', true],
    ['a 22 h flight', '2026-12-10T17:00:00.000Z', '2026-12-11T15:00:00.000Z', false],
    [
      '23 h noon to noon across spring forward',
      '2026-03-07T17:00:00.000Z',
      '2026-03-08T16:00:00.000Z',
      true,
    ],
    ['22.5 h across spring forward', '2026-03-07T17:00:00.000Z', '2026-03-08T15:30:00.000Z', false],
    ['60 h trip', '2026-12-10T17:00:00.000Z', '2026-12-13T05:00:00.000Z', true],
  ])('%s', (id, start, end, expected) => {
    expect(isAllDayEvent({ end, id, start }, { timeZone })).toBe(expected);
  });

  it('reads daylight saving in the display zone', () => {
    expect(
      isAllDayEvent(
        { end: '2026-03-09T04:00:00.000Z', id: 'dst', start: '2026-03-08T05:00:00.000Z' },
        { timeZone },
      ),
    ).toBe(true);

    expect(
      isAllDayEvent(
        { end: '2026-12-10T07:00:00.000Z', id: 'redeye', start: '2026-12-10T03:00:00.000Z' },
        { timeZone },
      ),
    ).toBe(false);

    expect(
      isAllDayEvent({ id: 'date', start: '2026-12-10T12:00:00.000Z' }, { dateOnly: true }),
    ).toBe(true);
  });
});

describe('toDayItems', () => {
  it('counts days from the range start on real dates', () => {
    const range = getVisibleRange({
      date: '2026-12-09T12:00:00.000Z',
      mode: 'week',
      timeZone: 'America/Los_Angeles',
      weekStartsOn: 0,
    });

    const items = toDayItems(
      [
        { end: '2026-12-01T08:00:00.000Z', id: 'before', start: '2026-11-27T08:00:00.000Z' },
        { end: '2026-12-10T08:00:00.000Z', id: 'wed', start: '2026-12-09T08:00:00.000Z' },
        { id: 'point', start: '2026-12-12T20:00:00.000Z' },
      ],
      range,
    );

    expect(items.map(({ first, id, last }) => ({ first, id, last }))).toEqual([
      { first: -9, id: 'before', last: -6 },
      { first: 3, id: 'wed', last: 3 },
      { first: 6, id: 'point', last: 6 },
    ]);
  });
});
