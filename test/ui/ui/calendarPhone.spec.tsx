import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';
import { CALENDAR_SENSORS } from '../../../packages/ui/src/calendar/CalendarDnd.js';
import { useBrowserTimeZone } from '../../../packages/ui/src/calendar/useBrowserTimeZone.js';

const gridDay = (name: string) =>
  within(document.querySelector<HTMLElement>('.frog-calendar__compact-grid')!).getByRole('button', {
    name,
  });

type Row = { color?: string; end?: string; id: string; start: string; title: string };

const rows: Row[] = [
  {
    color: '#2563eb',
    end: '2026-12-09T15:30:00.000Z',
    id: 'standup',
    start: '2026-12-09T15:00:00.000Z',
    title: 'Standup',
  },
  {
    color: '#16a34a',
    end: '2026-12-09T19:00:00.000Z',
    id: 'review',
    start: '2026-12-09T18:00:00.000Z',
    title: 'Review',
  },
  {
    end: '2026-12-11T05:00:00.000Z',
    id: 'offsite',
    start: '2026-12-08T05:00:00.000Z',
    title: 'Offsite',
  },
  ...[1, 2].map((index) => ({
    end: '2026-12-09T21:00:00.000Z',
    id: `busy-${index}`,
    start: '2026-12-09T20:00:00.000Z',
    title: `Busy ${index}`,
  })),
];

const calendar = (props: Partial<Parameters<typeof Calendar<Row>>[0]>) =>
  render(
    <Calendar<Row>
      date="2026-12-09T17:00:00.000Z"
      events={rows}
      mode="week"
      onNavigate={vi.fn()}
      onSetMode={vi.fn()}
      renderEvent={(row) => row.title}
      timeZone="America/New_York"
      {...props}
    />,
  );

describe('calendar on a phone (121)', () => {
  it('draws week as 3 days from the focused date below 720 px, labelled "3 days"', () => {
    const onNavigate = vi.fn();
    const view = calendar({ onNavigate, width: 600 });

    expect(view.container.querySelectorAll('.frog-calendar__day-column')).toHaveLength(3);
    expect(screen.getByRole('button', { name: '3 days' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(view.container.querySelector('.frog-calendar__header strong')?.textContent).toBe(
      'Dec 9 – 11, 2026',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(onNavigate).toHaveBeenCalledWith('2026-12-12T17:00:00.000Z');
  });

  it('keeps 7 days at 720 px and wider', () => {
    const view = calendar({ width: 720 });

    expect(view.container.querySelectorAll('.frog-calendar__day-column')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Week' })).toBeTruthy();
  });

  it('puts the modes in one menu on a phone-narrow calendar', () => {
    const onSetMode = vi.fn();
    const view = calendar({ labels: { mode: 'Mode' }, onSetMode, width: 390 });
    const menu = screen.getByRole('combobox', { name: 'Mode' });

    expect(
      within(menu)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Month', '3 days', 'Day']);
    expect(view.container.querySelector('.frog-calendar--phone')).toBeTruthy();

    fireEvent.change(menu, { target: { value: 'day' } });

    expect(onSetMode).toHaveBeenCalledWith('day');
  });

  it('draws month as dots with the picked day listed below the grid under 480 px', () => {
    const view = calendar({
      labels: { count: (count) => `${count} tasks` },
      mode: 'month',
      width: 390,
    });

    expect(view.container.querySelectorAll('.frog-calendar__compact-cell')).toHaveLength(42);
    expect(view.container.querySelector('.frog-calendar__month-grid')).toBeNull();

    const ninth = gridDay('Wednesday, December 9');

    expect(ninth.querySelectorAll('.frog-calendar__compact-dot')).toHaveLength(3);
    expect(ninth.querySelector('.frog-calendar__compact-more')).toBeTruthy();

    fireEvent.click(ninth);

    const list = screen.getByRole('region', { name: 'Wednesday, December 9' });

    expect(within(list).getByText('5 tasks')).toBeTruthy();
    expect(
      [...list.querySelectorAll('.frog-calendar__event')].map((chip) => chip.textContent),
    ).toEqual(['Offsite', 'Standup', 'Review', 'Busy 1', 'Busy 2']);
    expect(within(list).getByText('Dec 8 – Dec 10')).toBeTruthy();
  });

  describe('the month day list count', () => {
    const header = () =>
      document.querySelector('.frog-calendar__day-list-header span')?.textContent ?? '';

    const month = {
      events: [],
      labels: { count: (count: number) => `${count} tasks` },
      mode: 'month' as const,
      width: 390,
    };

    it("doesn't count 0 records while loading or after a failed load", () => {
      const loading = calendar({ ...month, loading: true });

      expect(header()).toBe('');

      loading.unmount();

      const fetching = calendar({ ...month, refreshing: true });

      expect(header()).toBe('');

      fetching.unmount();

      calendar({ ...month, failed: true, overlay: <div role="alert">Couldn’t load tasks</div> });

      expect(header()).toBe('');
    });

    it('counts 0 records for a month that loaded empty, under its empty-state note', () => {
      calendar({
        ...month,
        overlay: (
          <div className="fb-view-state__pill" role="status">
            <span>Nothing scheduled this month</span>
          </div>
        ),
      });

      expect(header()).toBe('0 tasks');
    });

    it("doesn't count 0 records after a failed refresh that keeps the old events", () => {
      calendar({
        ...month,
        date: '2027-01-15T17:00:00.000Z',
        events: rows,
        failed: true,
        status: (
          <div className="fb-view-state__banner" role="alert">
            Couldn’t refresh tasks
          </div>
        ),
      });

      expect(header()).toBe('');
    });
  });

  it('opens day view from the day list heading', () => {
    const onOpenDay = vi.fn();

    calendar({ mode: 'month', onOpenDay, width: 390 });
    fireEvent.click(gridDay('Wednesday, December 9'));

    fireEvent.click(
      within(screen.getByRole('region', { name: 'Wednesday, December 9' })).getByRole('button', {
        name: 'Wednesday, December 9',
      }),
    );

    expect(onOpenDay).toHaveBeenCalledWith('2026-12-09T05:00:00.000Z');
  });

  it('shrinks the gutter to 44 px on a narrow day view', () => {
    const view = calendar({ mode: 'day', width: 390 });
    const grid = view.container.querySelector<HTMLElement>('.frog-calendar__time-grid');

    expect(grid?.style.getPropertyValue('--frog-calendar-gutter')).toBe('44px');
  });

  it('lifts a chip on a 400 ms touch hold and lets a swipe scroll', () => {
    expect(CALENDAR_SENSORS.touch.activationConstraint).toEqual({ delay: 400, tolerance: 6 });
  });
});

describe('time zone label (118)', () => {
  it('names the zone in the grid corner, with the long name as its tooltip', () => {
    const view = calendar({ width: 1200 });
    const corner = view.container.querySelector('.frog-calendar__zone');

    expect(corner?.textContent).toBe('EST');
    expect(corner?.getAttribute('title')).toBe('Eastern Standard Time');
  });

  it('shows both names on the week the clocks change', () => {
    const view = calendar({ date: '2026-11-03T17:00:00.000Z', width: 1200 });

    expect(view.container.querySelector('.frog-calendar__zone')?.textContent).toBe('EDT → EST');
  });

  it('re-reads the browser zone when the window gets focus', () => {
    const resolved = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions');
    const { result } = renderHook(() => useBrowserTimeZone());
    const before = result.current;

    resolved.mockReturnValue({
      ...new Intl.DateTimeFormat().resolvedOptions(),
      timeZone: 'Asia/Tokyo',
    });

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(before).not.toBe('Asia/Tokyo');
    expect(result.current).toBe('Asia/Tokyo');

    resolved.mockRestore();
  });
});

describe('phone fixes from the independent review', () => {
  it('tapping Nov 30 in the December compact grid lists Nov 30', () => {
    calendar({
      events: [
        {
          end: '2026-11-30T15:30:00.000Z',
          id: 'nov30',
          start: '2026-11-30T15:00:00.000Z',
          title: 'Month end',
        },
      ],
      mode: 'month',
      width: 390,
    });

    fireEvent.click(gridDay('Monday, November 30'));

    expect(screen.getByRole('region', { name: 'Monday, November 30' }).textContent).toContain(
      'Month end',
    );
  });

  it('the 3-day title in Santiago names only the 3 shown days', () => {
    const view = calendar({
      date: '2026-09-06T15:00:00.000Z',
      events: [],
      mode: 'week',
      timeZone: 'America/Santiago',
      width: 600,
    });

    expect(view.container.querySelector('.frog-calendar__header strong')?.textContent).toBe(
      'Sep 6 – 8, 2026',
    );
  });
});
