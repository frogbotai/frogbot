import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';
import * as core from '../../../packages/ui/src/calendar/core/index.js';

vi.mock('../../../packages/ui/src/calendar/core/index.js', async (load) => {
  const actual = await load<typeof core>();

  return {
    ...actual,
    classifyEvent: vi.fn(actual.classifyEvent),
    expandToCells: vi.fn(actual.expandToCells),
    toDayItems: vi.fn(actual.toDayItems),
  };
});

type Row = { end?: string; id: string; start: string; title: string };

type View = {
  date: string;
  dateOnly: boolean;
  events: Row[];
  mode: 'month' | 'week';
  timeZone: string;
};

const HOUR = 3_600_000;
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

function drag(container: HTMLElement) {
  const chip = container.querySelector<HTMLElement>('.frog-calendar__event');

  if (!chip) throw new Error('No event to drag');

  fireEvent.mouseDown(chip, { button: 0, clientX: 10, clientY: 10 });
  move(30);
}

function move(clientX: number) {
  act(() => void fireEvent.mouseMove(document, { clientX, clientY: 10 }));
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
    ['month', [core.classifyEvent, core.toDayItems]],
    ['week', [core.classifyEvent]],
  ] as const)('moving the pointer in %s places no event again', (mode, idle) => {
    const next = random(7);
    const view: View = {
      date: '2026-11-01',
      dateOnly: false,
      events: Array.from({ length: 40 }, (_, id) => randomRow(next, String(id), '2026-11-01')),
      mode,
      timeZone: 'America/New_York',
    };

    const { container } = render(element(view));

    drag(container);

    expect(container.querySelector('.frog-calendar__event--dragging')).not.toBeNull();

    vi.clearAllMocks();

    for (let x = 150; x < 700; x += 100) {
      move(x);

      expect(container.querySelectorAll('[class*="--placing"]')).not.toHaveLength(0);
    }

    const placed = vi.mocked(core.expandToCells).mock.calls.map(([events]) => events.length);

    expect(placed).not.toContain(view.events.length);

    for (const work of idle) expect(work).not.toHaveBeenCalled();

    cancel();
  });

  it.each(['month', 'week'] as const)('redraws an event edited in place in %s', (mode) => {
    const event: Row = {
      end: '2026-11-02T18:00:00.000Z',
      id: 'a',
      start: '2026-11-02T17:00:00.000Z',
      title: 'Edited',
    };

    const view: View = {
      date: '2026-11-01',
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

  it('shows what a new calendar shows after events, dates, zones and modes change mid-drag', () => {
    const next = random(42);

    for (let round = 0; round < 6; round++) {
      let view: View = {
        date: DATES[round % DATES.length],
        dateOnly: next(3) === 0,
        events: [],
        mode: next(2) ? 'month' : 'week',
        timeZone: ZONES[next(ZONES.length)],
      };

      let id = 0;
      const row = () => randomRow(next, String(id++), view.date);

      view.events = [
        {
          end: `${view.date}T18:00:00.000Z`,
          id: 'held',
          start: `${view.date}T17:00:00.000Z`,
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

        if (change === 4) view = { ...view, mode: view.mode === 'month' ? 'week' : 'month' };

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
