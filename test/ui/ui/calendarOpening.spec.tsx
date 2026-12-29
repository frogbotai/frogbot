import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CalendarEvent } from '../../../packages/ui/src/calendar/core/index.js';
import { TimeGrid } from '../../../packages/ui/src/calendar/TimeGrid.js';

type Event = CalendarEvent & { title: string };

const base = {
  hourHeight: 48,
  locale: 'en-US',
  mode: 'week' as const,
  renderEvent: (event: Event) => event.title,
  timeZone: 'UTC',
};

const NEXT_WEEK = '2026-12-16T12:00:00.000Z';

const early = {
  end: '2026-12-16T07:00:00.000Z',
  id: 'early',
  start: '2026-12-16T06:00:00.000Z',
  title: 'Early',
};

const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');

const scroller = () => {
  const node = document.querySelector<HTMLElement>('.frog-calendar__time-scroll');

  if (!node) throw new Error('no time scroll');

  return node;
};

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('frog-calendar__time-scroll') ? 600 : 0;
    },
  });
});

afterAll(() => {
  if (clientHeight) Object.defineProperty(HTMLElement.prototype, 'clientHeight', clientHeight);
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T14:00:00.000Z'));
});

afterEach(() => vi.useRealTimers());

describe('where the time grid opens', () => {
  it('ignores the after-midnight piece of an overnight event', () => {
    render(
      <TimeGrid<Event>
        {...base}
        date={NEXT_WEEK}
        events={[
          {
            end: '2026-12-15T01:00:00.000Z',
            id: 'deploy',
            start: '2026-12-14T23:00:00.000Z',
            title: 'Night deploy',
          },
        ]}
      />,
    );

    expect(scroller().scrollTop).toBe(360);
  });

  it('opens a week with only a Tue 22:00 – Wed 02:00 event at work start', () => {
    render(
      <TimeGrid<Event>
        {...base}
        date={NEXT_WEEK}
        events={[
          {
            end: '2026-12-16T02:00:00.000Z',
            id: 'late',
            start: '2026-12-15T22:00:00.000Z',
            title: 'Late release',
          },
        ]}
        workHours={{ end: 17, start: 9 }}
      />,
    );

    expect(scroller().scrollTop).toBe(408);
  });

  it('does not re-scroll when a save adds the first timed event', () => {
    const view = render(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[]} />);

    scroller().scrollTop = 700;
    fireEvent.scroll(scroller());

    view.rerender(
      <TimeGrid<Event>
        {...base}
        date={NEXT_WEEK}
        events={[
          {
            end: '2026-12-16T16:00:00.000Z',
            id: 'new',
            start: '2026-12-16T15:00:00.000Z',
            title: 'Created at 3 PM',
          },
        ]}
      />,
    );

    expect(scroller().scrollTop).toBe(700);
  });

  it('does not re-scroll when the only timed event is deleted', () => {
    const meeting = {
      end: '2026-12-16T19:00:00.000Z',
      id: 'meeting',
      start: '2026-12-16T18:00:00.000Z',
      title: 'Meeting',
    };

    const view = render(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[meeting]} />);

    scroller().scrollTop = 864;
    fireEvent.scroll(scroller());
    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[]} />);

    expect(scroller().scrollTop).toBe(864);
  });

  it("opens again once when a range's first load ends, and not on a later refresh", () => {
    const view = render(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[]} refreshing />);

    expect(scroller().scrollTop).toBe(360);

    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} />);

    expect(scroller().scrollTop).toBe(264);

    scroller().scrollTop = 700;
    fireEvent.scroll(scroller());
    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} refreshing />);
    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} />);

    expect(scroller().scrollTop).toBe(700);
  });

  it('opens as the first events show, and stays put when the held skeleton leaves', () => {
    const view = render(
      <TimeGrid<Event> {...base} date={NEXT_WEEK} events={[]} loading refreshing />,
    );

    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} loading />);

    expect(scroller().scrollTop).toBe(264);

    scroller().scrollTop = 700;
    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} />);

    expect(scroller().scrollTop).toBe(700);
  });

  it('stays where the person scrolled while the range loaded', () => {
    const view = render(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[]} refreshing />);

    scroller().scrollTop = 700;
    fireEvent.scroll(scroller());
    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} />);

    expect(scroller().scrollTop).toBe(700);
  });

  it('stays still under a press that began while the range loaded', () => {
    const view = render(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[]} refreshing />);

    fireEvent.scroll(scroller());
    fireEvent.pointerDown(document.querySelector('.frog-calendar__day-column')!);
    view.rerender(<TimeGrid<Event> {...base} date={NEXT_WEEK} events={[early]} />);

    expect(scroller().scrollTop).toBe(360);
  });
});

describe('past events', () => {
  it.each([
    ['no end', undefined],
    ['an end on the same date', '2026-12-08T12:00:00.000Z'],
  ])("keeps today's date-only all-day event bright at 1 PM in New York (%s)", (_, end) => {
    vi.setSystemTime(new Date('2026-12-08T18:00:00.000Z'));

    render(
      <TimeGrid<Event>
        {...base}
        date="2026-12-08T17:00:00.000Z"
        dateOnly
        events={[{ end, id: 'd', start: '2026-12-08T12:00:00.000Z', title: 'Launch day' }]}
        timeZone="America/New_York"
      />,
    );

    expect(
      screen.getByText('Launch day').closest('.frog-calendar__event')?.classList,
    ).not.toContain('frog-calendar__event--past');
  });

  it("dims yesterday's date-only all-day event", () => {
    vi.setSystemTime(new Date('2026-12-08T18:00:00.000Z'));

    render(
      <TimeGrid<Event>
        {...base}
        date="2026-12-08T17:00:00.000Z"
        dateOnly
        events={[{ id: 'y', start: '2026-12-07T12:00:00.000Z', title: 'Yesterday' }]}
        timeZone="America/New_York"
      />,
    );

    expect(screen.getByText('Yesterday').closest('.frog-calendar__event')?.classList).toContain(
      'frog-calendar__event--past',
    );
  });
});
