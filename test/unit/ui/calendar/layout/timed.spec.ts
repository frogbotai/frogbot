import { describe, expect, it } from 'vitest';

import {
  layoutTimed,
  type TimedItem,
  type TimedLayout,
} from '../../../../../packages/ui/src/calendar/core/layout/timed';

const minutes = (time: string) => {
  const [hours, mins] = time.split(':').map(Number);

  return hours * 60 + mins;
};

const item = (id: string, start: string, end: string): TimedItem => ({
  end: minutes(end),
  id,
  start: minutes(start),
});

const DAY = 1_440;
const GAP = 11;
const TITLE_BAND = 20;
const MIN_TITLE_PX = 56;

type Fixture = { events: TimedItem[]; key: string };

const fixtures: Fixture[] = [
  { events: [item('a', '10:00', '11:00'), item('b', '10:30', '11:30')], key: 'pair' },
  {
    events: [item('a', '09:00', '10:30'), item('b', '09:30', '11:00'), item('c', '10:30', '11:30')],
    key: 'staircase',
  },
  {
    events: [
      item('a', '13:00', '17:00'),
      item('b', '13:45', '14:15'),
      item('c', '14:30', '15:30'),
      item('d', '16:00', '16:45'),
    ],
    key: 'long-under-shorts',
  },
  {
    events: [item('c', '09:00', '10:00'), item('a', '09:00', '10:00'), item('b', '09:00', '10:00')],
    key: 'twins3',
  },
  { events: [item('a', '09:00', '10:30'), item('b', '09:20', '10:00')], key: 'within30' },
  {
    events: [
      item('a', '09:00', '10:30'),
      item('b', '09:45', '10:45'),
      item('c', '11:00', '12:15'),
      item('d', '12:00', '12:30'),
    ],
    key: 'apart45',
  },
  {
    events: [
      item('a', '09:00', '09:15'),
      item('b', '09:15', '10:00'),
      item('c', '11:00', '11:05'),
      item('d', '11:06', '11:30'),
    ],
    key: 'short',
  },
  {
    events: [item('a', '12:00', '13:00'), item('b', '12:00', '12:00'), item('c', '13:30', '13:30')],
    key: 'zero',
  },
  {
    events: [
      item('e01', '13:00', '17:00'),
      item('e02', '13:00', '14:30'),
      item('e03', '13:00', '14:00'),
      item('e04', '13:15', '13:45'),
      item('e05', '13:30', '14:30'),
      item('e06', '13:30', '15:00'),
      item('e07', '14:00', '15:00'),
      item('e08', '14:15', '15:15'),
      item('e09', '14:30', '16:30'),
      item('e10', '15:00', '15:45'),
      item('e11', '15:30', '16:30'),
    ],
    key: 'crowded',
  },
  {
    events: [
      item('a', '08:00', '10:00'),
      item('b', '08:00', '08:45'),
      item('c', '08:00', '08:30'),
      item('d', '09:00', '10:30'),
      item('e', '10:15', '11:30'),
    ],
    key: 'chain',
  },
  {
    events: [item('a', '09:00', '09:30'), item('b', '09:30', '10:30'), item('c', '10:30', '11:00')],
    key: 'adjacent',
  },
  { events: [item('a', '09:00', '12:00'), item('b', '10:30', '11:00')], key: 'nested' },
  {
    events: [item('a', '09:00', '10:00'), item('b', '09:00', '09:15'), item('c', '09:30', '10:00')],
    key: 'short-then-later',
  },
  {
    events: [
      item('a', '09:00', '10:30'),
      item('b', '09:30', '10:30'),
      item('c', '10:00', '12:00'),
      item('d', '10:00', '11:00'),
    ],
    key: 'mockup-bug',
  },
  {
    events: [
      { end: DAY, id: 'a', start: minutes('23:00') },
      { end: DAY, id: 'b', start: minutes('23:30') },
      item('c', '22:15', '23:00'),
    ],
    key: 'midnight-d1',
  },
  {
    events: [
      { end: minutes('01:00'), id: 'a', start: 0 },
      { end: minutes('00:30'), id: 'b', start: 0 },
      item('c', '00:15', '01:15'),
    ],
    key: 'midnight-d2',
  },
];

const widths = [
  { columnPx: 200, label: 'desktop week column' },
  { columnPx: 110, label: 'phone 3-day column' },
];

type Drawn = {
  height: number;
  id: string;
  ids?: string[];
  more?: boolean;
  top: number;
  w: number;
  x: number;
  z: number;
};

function draw(events: TimedItem[], layout: TimedLayout, usablePx: number, hourPx: number) {
  const chips: Drawn[] = [];

  for (const event of events) {
    const box = layout.boxes.get(event.id);

    if (!box) continue;

    chips.push({
      height: Math.max(((event.end - event.start) / 60) * hourPx - 2, 18),
      id: event.id,
      top: (event.start / 60) * hourPx + 1,
      w: box.width * usablePx - 1,
      x: box.left * usablePx + 1,
      z: 2 + box.layer,
    });
  }

  for (const run of layout.more) {
    chips.push({
      height: Math.max(((run.end - run.start) / 60) * hourPx - 2, 18),
      id: `+${run.ids.join(',')}`,
      ids: run.ids,
      more: true,
      top: (run.start / 60) * hourPx + 1,
      w: run.width * usablePx - 2,
      x: run.left * usablePx + 2,
      z: 50,
    });
  }

  return chips.sort((a, b) => a.z - b.z);
}

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.min(a1, b1) - Math.max(a0, b0);

function uncoveredTitle(chip: Drawn, above: Drawn[]) {
  const y0 = chip.top;
  const y1 = chip.top + Math.min(chip.height, TITLE_BAND);
  let free: [number, number][] = [[chip.x, chip.x + chip.w]];

  for (const other of above) {
    if (overlap(y0, y1, other.top, other.top + other.height) <= 2) continue;

    free = free.flatMap(([from, to]): [number, number][] => {
      if (other.x + other.w <= from + 1 || other.x >= to - 1) return [[from, to]];

      return [
        ...(other.x > from ? [[from, other.x] as [number, number]] : []),
        ...(other.x + other.w < to ? [[other.x + other.w, to] as [number, number]] : []),
      ];
    });
  }

  return free.reduce((longest, [from, to]) => Math.max(longest, to - from), 0);
}

function invariants(fixture: Fixture, columnPx: number, hourPx = 56) {
  const usablePx = columnPx - GAP;
  const layout = layoutTimed(fixture.events, { columnPx: usablePx, hourPx });
  const painted = draw(fixture.events, layout, usablePx, hourPx);
  const chips = painted.filter((chip) => !chip.more);
  const covered: string[] = [];
  const unreadable: string[] = [];

  for (const chip of chips) {
    const free = uncoveredTitle(chip, painted.slice(painted.indexOf(chip) + 1));

    if (free < chip.w - 2) covered.push(chip.id);

    if (free < MIN_TITLE_PX) unreadable.push(chip.id);
  }

  const edge = columnPx - 14;
  const minWaste = Math.max(30, 0.2 * columnPx);
  const wasted = painted.filter((chip) => {
    let limit = edge;

    for (const other of painted) {
      if (
        other === chip ||
        overlap(chip.top, chip.top + chip.height, other.top, other.top + other.height) <= 2
      ) {
        continue;
      }

      if (other.x + other.w > chip.x + chip.w - 1) {
        limit = Math.min(limit, Math.max(other.x, chip.x + chip.w));
      }
    }

    return limit - (chip.x + chip.w) >= minWaste;
  });

  const folded = new Set(layout.more.flatMap((run) => run.ids));
  const lost = fixture.events.filter(
    (event) => !layout.boxes.has(event.id) && !folded.has(event.id),
  );

  const tiny = chips.filter((chip) => chip.height < 10 || chip.w < 8);

  return {
    I1: covered,
    I2: unreadable,
    I3: wasted.map((chip) => chip.id),
    I4: [...lost.map((event) => event.id), ...tiny.map((chip) => chip.id)],
  };
}

function orders<T>(values: T[]): T[][] {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const result = [values, [...values].reverse()];

  for (let round = 0; round < 4; round++) {
    const shuffled = [...values];

    for (let index = shuffled.length - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));

      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }

    result.push(shuffled);
  }

  return result;
}

const signature = (layout: TimedLayout) =>
  JSON.stringify([
    [...layout.boxes.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    layout.more.map((run) => [...run.ids].sort()),
  ]);

const shown = (layout: TimedLayout) =>
  Object.fromEntries(
    [...layout.boxes.entries()].map(([id, box]) => [
      id,
      [Number(box.left.toFixed(3)), Number(box.width.toFixed(3))],
    ]),
  );

describe('layoutTimed invariants', () => {
  describe.each(widths)('in a $label', ({ columnPx }) => {
    it.each(fixtures)('keeps every title readable in $key', (fixture) => {
      expect(invariants(fixture, columnPx)).toEqual({ I1: [], I2: [], I3: [], I4: [] });
    });

    it.each(fixtures)('lays out $key the same for six input orders (I5)', (fixture) => {
      const options = { columnPx: columnPx - GAP, hourPx: 56 };
      const signatures = orders(fixture.events).map((events) =>
        signature(layoutTimed(events, options)),
      );

      expect(new Set(signatures).size).toBe(1);
    });
  });
});

describe('layoutTimed rules', () => {
  const week = { columnPx: 188, hourPx: 48 };

  it('cascades a 10:30 meeting over a 9:00–12:00 block at 92% width', () => {
    const layout = layoutTimed(
      [item('block', '09:00', '12:00'), item('meeting', '10:30', '11:00')],
      week,
    );

    expect(shown(layout)).toEqual({ block: [0, 1], meeting: [0.08, 0.92] });
    expect(layout.boxes.get('meeting')).toMatchObject({ depth: 1, layer: 2 });
  });

  it('puts two events that both start at 2:00 side by side at half width', () => {
    const layout = layoutTimed([item('a', '14:00', '15:00'), item('b', '14:00', '15:00')], week);

    expect(shown(layout)).toEqual({ a: [0, 0.5], b: [0.5, 0.5] });
  });

  it('cascades Review over Sprint below Sprint’s title and time', () => {
    const layout = layoutTimed(
      [item('sprint', '09:00', '10:30'), item('review', '10:00', '11:00')],
      week,
    );

    expect(shown(layout)).toEqual({ review: [0.08, 0.92], sprint: [0, 1] });
  });

  it('keeps Customer call and Pair side by side at 171 px, and folds Pair at 110 px', () => {
    const events = [item('call', '09:30', '10:30'), item('pair', '10:00', '12:00')];

    expect(shown(layoutTimed(events, { columnPx: 171 - 12, hourPx: 48 }))).toEqual({
      call: [0, 0.5],
      pair: [0.5, 0.5],
    });

    const phone = layoutTimed(events, { columnPx: 110 - 12, hourPx: 48 });

    expect([...phone.boxes.keys()]).toEqual(['call']);
    expect(phone.more.map((run) => run.ids)).toEqual([['pair']]);
  });

  it('shares a cluster between a 15-minute standup and a 9:15 meeting', () => {
    const layout = layoutTimed(
      [item('standup', '09:00', '09:15'), item('meeting', '09:15', '10:00')],
      week,
    );

    expect(shown(layout)).toEqual({ meeting: [0.5, 0.5], standup: [0, 0.5] });
  });

  it('keeps twins in id order whatever the fetch order', () => {
    const twins = [item('b', '09:00', '10:00'), item('a', '09:00', '10:00')];

    expect(shown(layoutTimed(twins, week))).toEqual(shown(layoutTimed([...twins].reverse(), week)));
    expect(shown(layoutTimed(twins, week)).a).toEqual([0, 0.5]);
  });

  it('lays out the eight reference table inputs by this rule', () => {
    const rows: [TimedItem[], Record<string, [number, number]>][] = [
      [[item('a', '09:00', '10:00')], { a: [0, 1] }],
      [[item('a', '09:00', '10:00'), item('b', '10:00', '11:00')], { a: [0, 1], b: [0, 1] }],
      [[item('a', '09:00', '12:00'), item('b', '10:00', '11:00')], { a: [0, 1], b: [0.08, 0.92] }],
      [[item('a', '09:00', '10:00'), item('b', '09:15', '10:00')], { a: [0, 0.5], b: [0.5, 0.5] }],
      [
        [item('a', '09:00', '10:00'), item('b', '09:00', '10:00'), item('c', '09:00', '10:00')],
        { a: [0, 0.333], b: [0.333, 0.333], c: [0.667, 0.333] },
      ],
      [
        [item('a', '09:00', '10:00'), item('c', '09:30', '10:30'), item('b', '10:00', '11:00')],
        { a: [0, 0.5], b: [0, 0.5], c: [0.5, 0.5] },
      ],
      [[item('a', '09:00', '09:05'), item('b', '09:06', '09:20')], { a: [0, 0.5], b: [0.5, 0.5] }],
      [[item('b', '09:00', '10:00'), item('a', '09:00', '10:00')], { a: [0, 0.5], b: [0.5, 0.5] }],
    ];

    for (const [events, want] of rows) {
      expect(shown(layoutTimed(events, { columnPx: 189, hourPx: 48 }))).toEqual(want);
    }
  });
});

describe('layoutTimed fold', () => {
  const mutual = (count: number) =>
    Array.from({ length: count }, (_, index) => item(`e${index + 1}`, '13:00', '14:00'));

  const fold = (count: number, columnPx: number) => {
    const layout = layoutTimed(mutual(count), { columnPx: columnPx - 12, hourPx: 48 });

    return { more: layout.more.map((run) => run.ids.length), shown: layout.boxes.size };
  };

  it('folds by the 56 px floor, not by a column count', () => {
    expect(fold(3, 200)).toEqual({ more: [], shown: 3 });
    expect(fold(4, 200)).toEqual({ more: [2], shown: 2 });
    expect(fold(2, 110)).toEqual({ more: [1], shown: 1 });
    expect(fold(10, 200)).toEqual({ more: [8], shown: 2 });
  });

  it('shows all of a crowded day in day view, each at least 56 px wide', () => {
    const layout = layoutTimed(mutual(10), { columnPx: 988, hourPx: 48 });

    expect(layout.more).toEqual([]);
    expect([...layout.boxes.values()].every((box) => box.width * 988 >= 56)).toBe(true);
  });

  it('gives each separate run of hidden events its own "+N"', () => {
    const events = [
      item('long', '09:00', '13:00'),
      item('a1', '09:00', '10:00'),
      item('a2', '09:00', '10:00'),
      item('a3', '09:00', '10:00'),
      item('b1', '11:00', '12:00'),
      item('b2', '11:00', '12:00'),
      item('b3', '11:00', '12:00'),
    ];

    const layout = layoutTimed(events, { columnPx: 188, hourPx: 48 });

    expect(layout.more.map((run) => [run.start, run.ids.length])).toEqual([
      [minutes('09:00'), 2],
      [minutes('11:00'), 1],
    ]);
  });

  it('puts the "+N" in a 30 px strip and widens a chip that overlaps nothing hidden across it', () => {
    const events = [...mutual(4), item('late', '14:00', '15:00')];
    const layout = layoutTimed(events, { columnPx: 188, hourPx: 48 });
    const [run] = layout.more;

    expect(run.left * 188).toBeCloseTo(158);
    expect(run.width * 188).toBeCloseTo(30);
    expect(layout.boxes.get('late')?.width).toBeCloseTo(1);
  });

  it('never folds the selected record', () => {
    const layout = layoutTimed(mutual(4), { columnPx: 188, hourPx: 48, pinned: ['e4'] });

    expect(layout.boxes.has('e4')).toBe(true);
    expect(layout.boxes.size).toBe(2);
    expect(layout.more.flatMap((run) => run.ids).sort()).toEqual(['e2', 'e3']);
  });

  it('keeps every pinned record when two would fold', () => {
    const layout = layoutTimed(mutual(4), { columnPx: 188, hourPx: 48, pinned: ['e4', 'e3'] });

    expect([...layout.boxes.keys()].sort()).toEqual(['e3', 'e4']);
    expect(layout.more.flatMap((run) => run.ids).sort()).toEqual(['e1', 'e2']);
  });
});
