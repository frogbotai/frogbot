import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';
import { TimeGrid } from '../../../packages/ui/src/calendar/TimeGrid.js';
import { useNow } from '../../../packages/ui/src/calendar/useNow.js';

afterEach(() => vi.useRealTimers());

describe('useNow', () => {
  it('ticks on the minute boundary, on visibility and after a wall-clock jump', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T09:59:30.000Z'));

    const { result } = renderHook(() => useNow());

    expect(result.current).toBe(Date.parse('2026-12-08T09:59:30.000Z'));

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(result.current).toBe(Date.parse('2026-12-08T10:00:00.000Z'));

    act(() => {
      vi.setSystemTime(new Date('2026-12-08T10:00:10.000Z'));
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current).toBe(Date.parse('2026-12-08T10:00:10.000Z'));

    act(() => {
      vi.setSystemTime(new Date('2026-12-08T12:00:10.000Z'));
      vi.advanceTimersByTime(1_000);
    });

    expect(result.current).toBeGreaterThanOrEqual(Date.parse('2026-12-08T12:00:10.000Z'));
  });
});

describe('time grid opening', () => {
  const events = [
    {
      end: '2026-12-16T15:30:00.000Z',
      id: 'early',
      start: '2026-12-16T15:00:00.000Z',
      title: 'Early',
    },
  ];

  it('labels hours in the locale clock, fades the label near now and shows the now pill', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T09:50:00.000Z'));

    render(
      <TimeGrid
        date="2026-12-08T12:00:00.000Z"
        events={[]}
        hourHeight={48}
        locale="en-US"
        mode="week"
        renderEvent={(item) => item.id}
        timeZone="UTC"
      />,
    );

    const label = (text: string) =>
      [...document.querySelectorAll('.frog-calendar__times span')].find(
        (node) => node.textContent === text,
      );

    expect(label('12 AM')).toBeUndefined();
    expect(label('10 AM')?.hasAttribute('data-near-now')).toBe(true);
    expect(label('9 AM')?.hasAttribute('data-near-now')).toBe(false);
    expect(document.querySelector('.frog-calendar__now-label')?.textContent).toBe('9:50a');
    expect(screen.getByRole('button', { current: 'date' }).textContent).toBe('Tue 8');
  });

  it('uses a 24-hour clock and Monday-first headers in German', () => {
    render(
      <TimeGrid
        date="2026-12-08T12:00:00.000Z"
        events={[]}
        locale="de-DE"
        mode="week"
        renderEvent={(item) => item.id}
        timeZone="UTC"
        weekStartsOn={1}
      />,
    );

    expect(document.querySelector('.frog-calendar__times span')?.textContent).toBe('01');
    expect(document.querySelector('.frog-calendar__day-name')?.textContent).toBe('Mo 7');
  });

  it('shades the hours outside workHours', () => {
    render(
      <TimeGrid
        date="2026-12-16T12:00:00.000Z"
        events={events}
        hourHeight={48}
        mode="day"
        renderEvent={(item) => item.id}
        timeZone="UTC"
        workHours={{ end: 17, start: 9 }}
      />,
    );

    const shades = [...document.querySelectorAll<HTMLElement>('.frog-calendar__offhours')];

    expect(shades.map(({ style }) => [style.top, style.height])).toEqual([
      ['0px', `${9 * 48}px`],
      [`${17 * 48}px`, `${7 * 48}px`],
    ]);
  });

  it('titles the range, disables Today while today shows and translates the modes', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T09:50:00.000Z'));

    render(
      <Calendar
        date="2026-12-08T12:00:00.000Z"
        events={[]}
        labels={{ modes: { day: 'Tag', month: 'Monat', week: 'Woche' }, today: 'Heute' }}
        mode="week"
        renderEvent={(item) => item.id}
        timeZone="UTC"
      />,
    );

    expect(document.querySelector('.frog-calendar__header strong')?.textContent).toBe(
      'Dec 6 – 12, 2026',
    );
    expect(screen.getByRole('button', { name: 'Heute' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    expect(
      screen.getAllByRole('button', { pressed: true }).map((node) => node.textContent),
    ).toEqual(['Woche']);
  });
});
