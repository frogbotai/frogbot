import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';

type Row = { end?: string; id: string; start: string; title: string };

const rows: Row[] = [
  { end: '2026-12-09T15:30:00.000Z', id: 'a', start: '2026-12-09T15:00:00.000Z', title: 'A' },
];

const cal = (props: Partial<Parameters<typeof Calendar<Row>>[0]>) =>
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

describe('phone calendar mode menu and compact month paging', () => {
  it('the phone mode menu reads "3 days" for week while Day is shown (121 rule 1, Done when 1)', () => {
    cal({ labels: { mode: 'Mode' }, mode: 'day', width: 390 });
    const menu = screen.getByRole('combobox', { name: 'Mode' });

    expect(
      within(menu)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['month', '3 days', 'day']);
  });

  it('the phone mode menu reads "3 days" for week while Month is shown', () => {
    cal({ labels: { mode: 'Mode' }, mode: 'month', width: 390 });
    const menu = screen.getByRole('combobox', { name: 'Mode' });

    expect(
      within(menu)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toContain('3 days');
  });

  it('a 600 px day view also labels the Week button "3 days"', () => {
    cal({ mode: 'day', width: 600 });

    expect(screen.queryByRole('button', { name: '3 days' })).toBeTruthy();
  });

  it('compact month: a day picked in one month does not stay selected after paging to the next', () => {
    const view = cal({ mode: 'month', width: 390, date: '2026-12-09T17:00:00.000Z' });
    fireEvent.click(screen.getByRole('button', { name: 'Thursday, December 31' }));

    view.rerender(
      <Calendar<Row>
        date="2027-01-09T17:00:00.000Z"
        events={rows}
        mode="month"
        onNavigate={vi.fn()}
        onSetMode={vi.fn()}
        renderEvent={(row) => row.title}
        timeZone="America/New_York"
        width={390}
      />,
    );

    const pressed = view.container.querySelector(
      '.frog-calendar__compact-cell[aria-pressed="true"]',
    );

    expect(pressed?.getAttribute('aria-label')).toBe('Friday, January 1');
  });
});
