import { readFileSync } from 'node:fs';

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getFloatingRange, getVisibleRange } from '../../../packages/ui/src/calendar/core/index.js';
import { MonthGrid } from '../../../packages/ui/src/calendar/MonthGrid.js';
import { TimeGrid } from '../../../packages/ui/src/calendar/TimeGrid.js';

type Event = { end?: string; id: string; start: string; title: string };

const css = ['calendar.css', 'calendar-days.css']
  .map((file) => readFileSync(`packages/ui/src/calendar/${file}`, 'utf8'))
  .join('\n');

const rules = (selector: string) =>
  [...css.matchAll(new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*{([^}]*)}`, 'g'))].map(
    (match) => match[1],
  );

const at = (offset: number) => new Date(Date.UTC(2026, 11, 6 + offset)).toISOString();
const allDay = (id: string, first: number, last = first): Event => ({
  end: at(last + 1),
  id,
  start: at(first),
  title: id,
});

const topOf = (title: string) =>
  screen.getAllByText(title)[0]?.closest<HTMLElement>('.frog-calendar__event')?.style.top;

const nextWeekFrom = (shift: number) => [
  allDay('z', shift - 2, shift + 2),
  allDay('Onboarding', shift + 1, shift + 10),
  allDay('Migration', shift + 3, shift + 12),
  allDay('d', shift + 4),
  allDay('c', shift + 6, shift + 8),
  allDay('e', shift + 8, shift + 11),
];

describe('calendar all-day rows and month days', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps Onboarding and Migration in their all-day rows after "next week"', () => {
    const props = {
      events: nextWeekFrom(0),
      mode: 'week' as const,
      renderEvent: (item: Event) => item.title,
      timeZone: 'UTC',
    };

    const view = render(<TimeGrid date={at(0)} {...props} />);
    const before = { migration: topOf('Migration'), onboarding: topOf('Onboarding') };

    view.rerender(<TimeGrid date={at(7)} {...props} />);

    expect({ migration: topOf('Migration'), onboarding: topOf('Onboarding') }).toEqual(before);
  });

  it('keeps Onboarding and Migration in their month rows after "next month"', () => {
    const props = {
      events: nextWeekFrom(14),
      mode: 'month' as const,
      renderEvent: (item: Event) => item.title,
      timeZone: 'UTC',
    };

    const view = render(<MonthGrid date="2026-12-15T12:00:00.000Z" {...props} />);
    const before = { migration: topOf('Migration'), onboarding: topOf('Onboarding') };

    view.rerender(<MonthGrid date="2027-01-10T12:00:00.000Z" {...props} />);

    expect({ migration: topOf('Migration'), onboarding: topOf('Onboarding') }).toEqual(before);
  });

  it('opens the clicked day from its date number in a date-only calendar west of UTC', async () => {
    const timeZone = 'America/New_York';
    const onOpenDay = vi.fn();

    render(
      <MonthGrid
        date="2026-12-09T17:00:00.000Z"
        dateOnly
        events={[]}
        mode="month"
        onOpenDay={onOpenDay}
        renderEvent={() => null}
        timeZone={timeZone}
      />,
    );

    await userEvent.setup().click(screen.getByRole('button', { name: 'Wednesday, December 9' }));

    const opened = getFloatingRange(
      getVisibleRange({ date: onOpenDay.mock.calls[0][0], mode: 'day', timeZone }),
    );

    expect(opened.start).toBe('2026-12-09T00:00:00.000Z');
  });

  it('opens the clicked day from a "+N more" heading in a date-only calendar west of UTC', async () => {
    const timeZone = 'America/New_York';
    const onOpenDay = vi.fn();
    const user = userEvent.setup();
    const busy = Array.from({ length: 8 }, (_, index) => ({
      id: `e${index}`,
      start: '2026-12-09T12:00:00.000Z',
      title: `Item ${index}`,
    }));

    render(
      <MonthGrid
        date="2026-12-09T17:00:00.000Z"
        dateOnly
        events={busy}
        mode="month"
        onOpenDay={onOpenDay}
        renderEvent={(item) => item.title}
        timeZone={timeZone}
      />,
    );

    await user.click(screen.getByRole('button', { name: /more$/ }));

    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Wednesday, December 9' }),
    );

    const opened = getFloatingRange(
      getVisibleRange({ date: onOpenDay.mock.calls[0][0], mode: 'day', timeZone }),
    );

    expect(opened.start).toBe('2026-12-09T00:00:00.000Z');
  });

  it('lets the expanded all-day row scroll past its cap', () => {
    expect(rules('.frog-calendar__all-day.frog-calendar__all-day--expanded').join('')).toMatch(
      /overflow-y:\s*auto/,
    );
  });

  it('grows the all-day row without a height transition, so the grid never slides', () => {
    expect(rules('.frog-calendar__all-day').join('')).not.toMatch(/transition/);
  });

  it('moves the grid by the all-day row’s drawn height, not its unclamped height', () => {
    const capPx = 120;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const wanted = Number.parseFloat(
        this.style.getPropertyValue('--frog-calendar-all-day-height'),
      );

      const height = Number.isNaN(wanted) ? 0 : Math.min(wanted, capPx);

      return { bottom: height, height, left: 0, right: 700, top: 0, width: 700 } as DOMRect;
    });

    const many = Array.from({ length: 12 }, (_, index) => allDay(`row${index}`, 1));
    const props = {
      date: at(0),
      events: many,
      mode: 'week' as const,
      renderEvent: (item: Event) => item.title,
      timeZone: 'UTC',
    };

    const view = render(<TimeGrid {...props} allDayExpanded={false} />);
    const scroller = view.container.querySelector('.frog-calendar__time-scroll') as HTMLElement;
    let top = 0;

    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      },
    });

    view.rerender(<TimeGrid {...props} allDayExpanded />);

    expect(top).toBe(capPx - 92);
  });
});
