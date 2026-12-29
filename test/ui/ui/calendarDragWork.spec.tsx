import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';
import * as core from '../../../packages/ui/src/calendar/core/index.js';
import * as allDay from '../../../packages/ui/src/calendar/core/layout/allDay.js';

vi.mock('../../../packages/ui/src/calendar/core/index.js', async (load) => {
  const actual = await load<typeof core>();

  return {
    ...actual,
    classifyEvent: vi.fn(actual.classifyEvent),
    expandToCells: vi.fn(actual.expandToCells),
    toDayItems: vi.fn(actual.toDayItems),
  };
});

vi.mock('../../../packages/ui/src/calendar/core/layout/allDay.js', async (load) => {
  const actual = await load<typeof allDay>();

  return { ...actual, packRows: vi.fn(actual.packRows) };
});

type Row = { end?: string; id: string; start: string; title: string };

type View = {
  date: string;
  dateOnly: boolean;
  events: Row[];
  mode: 'day' | 'month' | 'week';
  timeZone: string;
};

const HOUR = 3_600_000;
const MODES = ['day', 'month', 'week'] as const;
const ZONES = ['UTC', 'America/New_York', 'Asia/Kolkata', 'Australia/Lord_Howe'];
const DATES = ['2026-03-08', '2026-04-05', '2026-10-04', '2026-11-01'];

function random(seed: number) {
  let state = seed;

  return (below: number) => {
    state = (state * 48_271) % 2_147_483_647;

    return state % below;
  };
}

function randomRow(next: (below: number) => number, id: string, date: string): Row {
  const start = Date.parse(date) + (next(20 * 24) - 10 * 24) * HOUR;
  const length = [0, 1, 23, 24, 25, 24 * (1 + next(9))][next(6)];

  return {
    ...(next(8) ? { end: new Date(start + length * HOUR).toISOString() } : {}),
    id,
    start: new Date(start).toISOString(),
    title: `Event ${id}`,
  };
}

const element = (view: View) => (
  <Calendar<Row>
    {...view}
    onMove={vi.fn()}
    onNavigate={vi.fn()}
    renderEvent={(row) => `${row.title} ${row.start} ${row.end}`}
    width={1000}
  />
);

function html(container: HTMLElement) {
  const copy = container.cloneNode(true) as HTMLElement;

  copy.querySelector('[id^="DndLiveRegion"]')?.remove();
  copy.querySelector('.frog-calendar__overlay')?.parentElement?.remove();

  return copy.innerHTML.replaceAll(/DndDescribedBy-\d+/g, 'DndDescribedBy');
}

const cancel = () => act(() => void fireEvent.keyDown(document, { code: 'Escape', key: 'Escape' }));

function drag(container: HTMLElement, title = '') {
  const chip = [...container.querySelectorAll<HTMLElement>('.frog-calendar__event')].find((event) =>
    event.textContent.includes(title),
  );

  if (!chip) throw new Error('No event to drag');

  fireEvent.mouseDown(chip, { button: 0, clientX: 10, clientY: 10 });
  move(30);
}

function move(clientX: number, clientY = 10) {
  act(() => void fireEvent.mouseMove(document, { clientX, clientY }));
}

beforeEach(() => {
  document.elementsFromPoint = () => [];

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const day = [...document.querySelectorAll('[data-calendar-day]')].indexOf(this);

    return day < 0 ? new DOMRect(-1000, 0, 9000, 600) : new DOMRect(day * 100, 0, 100, 600);
  });

  vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00Z'), toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the work a calendar drag repeats', () => {
  it.each([
    ['day', false],
    ['month', false],
    ['week', false],
    ['day', true],
    ['month', true],
    ['week', true],
  ] as const)('moving the pointer in %s places no event again, date-only %s', (mode, dateOnly) => {
    const next = random(7);
    const view: View = {
      date: '2026-11-01',
      dateOnly,
      events: Array.from({ length: 40 }, (_, id) => randomRow(next, String(id), '2026-11-01')),
      mode,
      timeZone: 'America/New_York',
    };

    const { container } = render(element(view));

    drag(container);

    expect(container.querySelector('.frog-calendar__event--dragging')).not.toBeNull();

    const moveTo = (at: number) => (mode === 'day' ? move(150, at) : move(at));

    moveTo(120);
    vi.clearAllMocks();

    for (let at = 150; at < 600; at += 100) {
      moveTo(at);

      expect(
        container.querySelectorAll('[class*="--placing"], .frog-calendar__draft'),
      ).not.toHaveLength(0);
    }

    const placed = vi.mocked(core.expandToCells).mock.calls.map(([events]) => events.length);

    expect(placed).not.toContain(view.events.length);

    for (const work of [core.classifyEvent, core.toDayItems, allDay.packRows]) {
      expect(work).not.toHaveBeenCalled();
    }

    cancel();
  });

  it.each(MODES)('redraws an event edited in place in %s', (mode) => {
    const event: Row = {
      end: '2026-11-02T18:00:00.000Z',
      id: 'a',
      start: '2026-11-02T17:00:00.000Z',
      title: 'Edited',
    };

    const view: View = {
      date: '2026-11-02',
      dateOnly: false,
      events: [event],
      mode,
      timeZone: 'UTC',
    };

    const kept = render(element(view));

    event.end = '2026-11-05T18:00:00.000Z';
    kept.rerender(element({ ...view, events: [event] }));

    const fresh = render(element({ ...view, events: [event] }));

    expect(html(kept.container)).toBe(html(fresh.container));
  });

  it.each(MODES)('draws a live update to an all-day event in the middle of a %s drag', (mode) => {
    const bar = (start: string, end: string): Row => ({
      end: `${end}T05:00:00.000Z`,
      id: 'bar',
      start: `${start}T05:00:00.000Z`,
      title: 'Bar',
    });

    const held: Row = {
      end: '2026-11-02T18:00:00.000Z',
      id: 'held',
      start: '2026-11-02T17:00:00.000Z',
      title: 'Held',
    };

    const view: View = {
      date: '2026-11-02',
      dateOnly: false,
      events: [held, bar('2026-11-03', '2026-11-05')],
      mode,
      timeZone: 'America/New_York',
    };

    const changed = {
      ...view,
      events: [
        held,
        bar('2026-11-02', '2026-11-04'),
        { ...bar('2026-11-02', '2026-11-07'), id: 'b' },
      ],
    };

    const kept = render(element(view));

    drag(kept.container, 'Held');
    kept.rerender(element(changed));
    move(150);

    const middle = html(kept.container);

    cancel();
    kept.unmount();

    const fresh = render(element(changed));

    drag(fresh.container, 'Held');
    move(150);

    expect(middle).toContain('frog-calendar__event--dragging');
    expect(middle).toBe(html(fresh.container));

    cancel();
  });

  it.each(MODES)('moves today at midnight in the middle of a %s drag', (mode) => {
    const view: View = {
      date: '2026-11-01',
      dateOnly: false,
      events: ['2026-11-01', '2026-11-02'].map((date) => ({
        end: `${date}T18:00:00.000Z`,
        id: date,
        start: `${date}T17:00:00.000Z`,
        title: date,
      })),
      mode,
      timeZone: 'America/New_York',
    };

    vi.setSystemTime('2026-11-02T04:59:00Z');

    const kept = render(element(view));

    drag(kept.container);

    const before = html(kept.container);

    vi.setSystemTime('2026-11-02T05:01:00Z');
    act(() => void fireEvent.focus(window));

    const after = html(kept.container);

    cancel();
    kept.unmount();

    const fresh = render(element(view));

    drag(fresh.container);

    expect(after).not.toBe(before);
    expect(after).toBe(html(fresh.container));

    cancel();
  });

  it('shows what a new calendar shows after events, dates, zones and modes change mid-drag', () => {
    const next = random(42);

    for (let round = 0; round < 6; round++) {
      let view: View = {
        date: DATES[round % DATES.length],
        dateOnly: next(3) === 0,
        events: [],
        mode: MODES[next(3)],
        timeZone: ZONES[next(ZONES.length)],
      };

      let id = 0;
      const row = () => randomRow(next, String(id++), view.date);

      view.events = [
        {
          end: `${view.date}T12:30:00.000Z`,
          id: 'held',
          start: `${view.date}T12:00:00.000Z`,
          title: 'Held',
        },
        ...Array.from({ length: 8 }, row),
      ];

      const kept = render(element(view));

      for (let step = 0; step < 5; step++) {
        drag(kept.container);

        const at = 1 + next(view.events.length - 1);
        const change = next(7);

        if (change === 0) view = { ...view, events: [...view.events, row()] };

        if (change === 1) view = { ...view, events: view.events.toSpliced(at, 1) };

        if (change === 2) {
          view = {
            ...view,
            events: view.events.with(at, { ...row(), id: view.events[at].id }),
          };
        }

        if (change === 3) view = { ...view, timeZone: ZONES[next(ZONES.length)] };

        if (change === 4) view = { ...view, mode: MODES[next(3)] };

        if (change === 5) view = { ...view, dateOnly: !view.dateOnly };

        if (change === 6) view = { ...view, date: DATES[next(DATES.length)] };

        kept.rerender(element(view));
        move(60 + step);
        cancel();

        const fresh = render(element(view));

        expect(html(kept.container), JSON.stringify({ change, round, step })).toBe(
          html(fresh.container),
        );

        fresh.unmount();

        if (!kept.container.querySelector('.frog-calendar__event')) break;
      }

      cleanup();
    }
  }, 30_000);
});
