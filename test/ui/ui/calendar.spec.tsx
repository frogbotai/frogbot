import { readFileSync } from 'node:fs';

import { DndContext } from '@dnd-kit/core';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EventChip } from '../../../packages/ui/src/calendar/EventChip.js';
import { MonthGrid } from '../../../packages/ui/src/calendar/MonthGrid.js';
import { TimeGrid, type TimeGridProps } from '../../../packages/ui/src/calendar/TimeGrid.js';
import { useBrowserTimeZone } from '../../../packages/ui/src/calendar/useBrowserTimeZone.js';
import { useCalendar } from '../../../packages/ui/src/calendar/useCalendar.js';

const event = {
  end: '2026-09-08T11:00:00.000Z',
  id: 'event-1',
  start: '2026-09-06T10:00:00.000Z',
  title: 'Planning',
};

describe('calendar UI', () => {
  it('renders a time grid from plain events and hides its drag source', () => {
    const view = render(
      <TimeGrid
        date="2026-09-06T12:00:00.000Z"
        events={[{ ...event, end: '2026-09-06T11:00:00.000Z' }]}
        mode="week"
        onNavigate={vi.fn()}
        renderEvent={(item) => item.title}
      />,
    );

    expect(screen.getByText('Planning')).toBeTruthy();

    view.rerender(
      <DndContext>
        <EventChip event={event} hidden renderEvent={(item) => item.title} />
        <div className="frog-calendar__overlay">Planning overlay</div>
      </DndContext>,
    );

    expect(view.container.querySelector('.frog-calendar__event--dragging')).toBeTruthy();
    expect(view.container.querySelectorAll('.frog-calendar__overlay')).toHaveLength(1);
  });

  it('keeps the drag source in layout so the overlay can measure it', () => {
    const css = readFileSync('packages/ui/src/calendar/calendar.css', 'utf8');
    const rule = css.match(/\.frog-calendar__event--dragging\s*{([^}]*)}/)?.[1] ?? '';

    expect(rule).toContain('opacity: 0');
    expect(rule).not.toContain('display');

    render(
      <TimeGrid
        date="2026-09-06T12:00:00.000Z"
        events={[
          { ...event, end: '2026-09-06T11:00:00.000Z' },
          { ...event, end: '2026-09-06T11:00:00.000Z', id: 'event-2', title: 'Overlap' },
        ]}
        mode="week"
        onNavigate={vi.fn()}
        renderEvent={(item) => item.title}
      />,
    );

    const chip = screen.getByText('Planning').closest<HTMLElement>('.frog-calendar__event');

    expect(chip?.style.width).toBe('calc(0.5 * (100% - var(--frog-calendar-create-gap)))');
    expect(chip?.style.height).not.toBe('');
  });

  const busy = (
    count: number,
    start = '2026-09-07T13:00:00.000Z',
    end = '2026-09-07T14:00:00.000Z',
  ) =>
    Array.from({ length: count }, (_, index) => ({
      end,
      id: `e${index + 1}`,
      start,
      title: `Busy ${index + 1}`,
    }));

  const week = (props: Partial<TimeGridProps<ReturnType<typeof busy>[number]>>) => (
    <TimeGrid
      date="2026-09-07T12:00:00.000Z"
      events={busy(4)}
      mode="week"
      renderEvent={(item, layout) =>
        `${item.title}${layout ? ` (${layout.variant === 'grid' ? layout.density : layout.variant})` : ''}`
      }
      timeZone="UTC"
      {...props}
    />
  );

  it('folds four overlapping events in a week column into two chips and a "+2" that lists the rest', async () => {
    const user = userEvent.setup();

    render(week({}));

    expect(screen.getByText('Busy 1 (regular)')).toBeTruthy();
    expect(screen.getByText('Busy 2 (regular)')).toBeTruthy();
    expect(screen.queryByText(/Busy 3/)).toBeNull();

    await user.click(screen.getByRole('button', { name: '2 more' }));

    const list = await screen.findByRole('dialog');

    expect(within(list).getAllByText(/^Busy [34] \(line\)$/)).toHaveLength(2);
  });

  it('never folds the open record', () => {
    render(week({ selectedId: 'e4' }));

    const chip = screen.getByText('Busy 4 (regular)').closest<HTMLElement>('.frog-calendar__event');

    expect(chip?.style.zIndex).toBe('40');
    expect(screen.queryByText(/Busy 3/)).toBeNull();
  });

  it('hands a 15-minute event a compact layout', () => {
    render(week({ events: busy(1, '2026-09-07T09:00:00.000Z', '2026-09-07T09:15:00.000Z') }));

    expect(screen.getByText('Busy 1 (compact)')).toBeTruthy();
  });

  it('shows the create line in the free strip only when records can be created', () => {
    const { container, rerender } = render(week({ events: [] }));
    const strip = () => container.querySelector('.frog-calendar__create-strip')!;

    fireEvent.pointerMove(strip(), { clientY: 10 });

    expect(container.querySelector('.frog-calendar__create-line')).toBeNull();
    expect(container.querySelector('.frog-calendar__day-column--creatable')).toBeNull();

    rerender(week({ events: [], onCreate: vi.fn() }));
    fireEvent.pointerMove(strip(), { clientY: 10 });

    expect(container.querySelector('.frog-calendar__day-column--creatable')).toBeTruthy();
    expect(container.querySelector('.frog-calendar__day-column')?.getAttribute('style')).toContain(
      '--frog-calendar-create-gap: 12px',
    );
  });

  it('renders six by seven month cells with one bar per multi-day event and an exact overflow', () => {
    const events = Array.from({ length: 6 }, (_, index) => ({
      ...event,
      id: `event-${index}`,
      title: `Event ${index}`,
    }));

    const { container } = render(
      <MonthGrid
        date="2026-09-06T12:00:00.000Z"
        events={events}
        mode="month"
        onNavigate={vi.fn()}
        renderEvent={(item, layout) => `${item.title} (${layout?.variant})`}
      />,
    );

    expect(container.querySelectorAll('.frog-calendar__month-cell')).toHaveLength(42);
    expect(screen.getAllByText(/^Event [01] \(bar\)$/)).toHaveLength(2);
    expect(screen.queryByText(/^Event [2-5]/)).toBeNull();
    expect(screen.getAllByText('+4 more')).toHaveLength(3);
    expect(barOf('Event 0 (bar)')).toEqual({ span: 3, startCol: 0 });
    expect(
      screen
        .getByText('Event 0 (bar)')
        .closest('.frog-calendar__month-week')
        ?.querySelector('.frog-calendar__month-date')?.textContent,
    ).toBe('6');
  });

  it('opens a day from its date number', async () => {
    const onOpenDay = vi.fn();

    render(
      <MonthGrid
        date="2026-09-06T12:00:00.000Z"
        events={[]}
        mode="month"
        onNavigate={vi.fn()}
        onOpenDay={onOpenDay}
        renderEvent={() => null}
        timeZone="UTC"
      />,
    );

    await userEvent.setup().click(screen.getByRole('button', { name: 'Wednesday, September 9' }));

    expect(onOpenDay).toHaveBeenCalledWith('2026-09-09T00:00:00.000Z');
  });
});

function barOf(title: string) {
  const chip = screen.getByText(title).closest<HTMLElement>('.frog-calendar__event');
  const percent = (value = '') => Number(/calc\(([\d.]+)%/.exec(value)?.[1] ?? NaN);
  const days = 7;

  return {
    span: Math.round((percent(chip?.style.width) * days) / 100),
    startCol: Math.round((percent(chip?.style.left) * days) / 100),
  };
}

describe('calendar in Los Angeles', () => {
  const timeZone = 'America/Los_Angeles';
  const hourHeight = 56;
  const week = '2026-09-09T19:00:00.000Z';

  afterEach(() => vi.useRealTimers());

  const pointer = (type: string, clientY: number) =>
    act(() => {
      window.dispatchEvent(new MouseEvent(type, { clientY }));
    });

  function columnOf(title: string, index = 0) {
    const chip = screen.getAllByText(title)[index]?.closest<HTMLElement>('.frog-calendar__event');
    const columns = [...document.querySelectorAll('.frog-calendar__day-column')];

    return {
      chip,
      column: columns.indexOf(chip?.closest('.frog-calendar__day-column') as Element),
    };
  }

  type Event = { end?: string; id: string; start: string; title: string };

  function renderWeek(events: Event[], props: Partial<TimeGridProps<Event>> = {}) {
    return render(
      <TimeGrid
        date={week}
        events={events}
        hourHeight={hourHeight}
        mode="week"
        renderEvent={(item) => item.title}
        timeZone={timeZone}
        {...props}
      />,
    );
  }

  it('places timed events on their local day and hour', () => {
    renderWeek(
      [
        {
          end: '2026-09-06T03:00:00.000Z',
          id: 'eve',
          start: '2026-09-06T02:00:00.000Z',
          title: 'Eve',
        },
        {
          end: '2026-09-05T22:00:00.000Z',
          id: 'meet',
          start: '2026-09-05T21:00:00.000Z',
          title: 'Meet',
        },
      ],
      { date: '2026-09-05T20:00:00.000Z' },
    );

    expect(document.querySelector('.frog-calendar__days-header')?.textContent).toContain('Sat 5');
    expect(columnOf('Eve')).toMatchObject({ column: 6 });
    expect(columnOf('Eve').chip?.style.top).toBe(`${19 * hourHeight}px`);
    expect(columnOf('Meet')).toMatchObject({ column: 6 });
    expect(columnOf('Meet').chip?.style.top).toBe(`${14 * hourHeight}px`);
  });

  it('draws the current-time line in the local today column at the local time', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-06T03:30:00.000Z'));
    renderWeek([], { date: '2026-09-05T20:00:00.000Z' });

    const lines = document.querySelectorAll<HTMLElement>(
      '.frog-calendar__now:not(.frog-calendar__now--faint)',
    );

    const columns = [...document.querySelectorAll('.frog-calendar__day-column')];

    expect(lines).toHaveLength(1);
    expect(document.querySelectorAll('.frog-calendar__now--faint')).toHaveLength(6);
    expect(columns.indexOf(lines[0].closest('.frog-calendar__day-column')!)).toBe(6);
    expect(lines[0].style.top).toBe(`${20.5 * hourHeight}px`);
  });

  it('shows an overnight event in both columns, clipped to each day', () => {
    renderWeek([
      {
        end: '2026-09-08T11:00:00.000Z',
        id: 'late',
        start: '2026-09-08T05:00:00.000Z',
        title: 'Late',
      },
    ]);

    const first = columnOf('Late', 0);
    const second = columnOf('Late', 1);

    expect([first.column, second.column]).toEqual([1, 2]);
    expect([first.chip?.style.top, first.chip?.style.height]).toEqual([
      `${22 * hourHeight}px`,
      `${2 * hourHeight}px`,
    ]);
    expect([second.chip?.style.top, second.chip?.style.height]).toEqual([
      '0px',
      `${4 * hourHeight}px`,
    ]);
    expect(within(first.chip!).queryByLabelText('Resize end')).toBeNull();
    expect(within(first.chip!).getByLabelText('Resize start')).toBeTruthy();
    expect(within(second.chip!).queryByLabelText('Resize start')).toBeNull();
    expect(within(second.chip!).getByLabelText('Resize end')).toBeTruthy();
  });

  it.each(['America/Los_Angeles', 'Pacific/Kiritimati', 'Etc/GMT+12'])(
    'shows a date-only value all day on its stored date in %s',
    (zone) => {
      renderWeek([{ id: 'due', start: '2026-09-07T12:00:00.000Z', title: 'Due' }], {
        dateOnly: true,
        timeZone: zone,
      });

      expect(document.querySelector('.frog-calendar__days-header')?.textContent).toContain('Sun 6');
      expect(screen.getByText('Due').closest('.frog-calendar__all-day')).toBeTruthy();
      expect(barOf('Due')).toEqual({ span: 1, startCol: 1 });
      expect(screen.queryByLabelText('Resize end')).toBeNull();
    },
  );

  it('shows a timed event of a day or more in the all-day row on its local days', () => {
    renderWeek([
      {
        end: '2026-09-09T05:00:00.000Z',
        id: 'trip',
        start: '2026-09-08T05:00:00.000Z',
        title: 'Trip',
      },
    ]);

    expect(screen.getAllByText('Trip')).toHaveLength(1);
    expect(screen.getByText('Trip').closest('.frog-calendar__all-day')).toBeTruthy();
    expect(barOf('Trip')).toEqual({ span: 2, startCol: 1 });
  });

  it('knows no time zone on the server, so the server renders no grid', () => {
    function Zone() {
      return <span>{useBrowserTimeZone() ?? 'none'}</span>;
    }

    expect(renderToString(<Zone />)).toContain('none');

    render(<Zone />);

    expect(screen.getByText(Intl.DateTimeFormat().resolvedOptions().timeZone)).toBeTruthy();
  });

  it('shows no resize handles and ignores resizes when there is no end to save', async () => {
    const event = {
      end: '2026-09-08T18:00:00.000Z',
      id: 'a',
      start: '2026-09-08T17:00:00.000Z',
      title: 'A',
    };

    renderWeek([event], { canResize: false });

    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.queryByLabelText('Resize end')).toBeNull();
    expect(screen.queryByLabelText('Resize start')).toBeNull();

    const onResize = vi.fn();
    const events = [event];
    const { result } = renderHook(() =>
      useCalendar({
        canResize: false,
        date: week,
        events,
        mode: 'week',
        onResize,
        timeZone,
      }),
    );

    await result.current.handlers.resize(event, 'end', '2026-09-08T20:00:00.000Z');

    expect(onResize).not.toHaveBeenCalled();
  });

  it('previews a resize while dragging, saves on release and restores on Escape', () => {
    const onResize = vi.fn();

    renderWeek(
      [{ end: '2026-09-08T18:00:00.000Z', id: 'a', start: '2026-09-08T17:00:00.000Z', title: 'A' }],
      { mode: 'day', onResize, date: '2026-09-08T19:00:00.000Z' },
    );

    const column = document.querySelector<HTMLElement>('.frog-calendar__day-column')!;
    column.getBoundingClientRect = () => ({ height: 24 * hourHeight, top: 0 }) as DOMRect;
    const chip = () => screen.getByText('A').closest<HTMLElement>('.frog-calendar__event')!;

    expect(chip().style.height).toBe(`${hourHeight}px`);

    fireEvent(
      screen.getByLabelText('Resize end'),
      new MouseEvent('pointerdown', { bubbles: true, clientY: 11 * hourHeight }),
    );

    pointer('pointermove', 13 * hourHeight);

    expect(chip().style.height).toBe(`${3 * hourHeight}px`);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(chip().style.height).toBe(`${hourHeight}px`);

    pointer('pointerup', 13 * hourHeight);

    expect(onResize).not.toHaveBeenCalled();

    fireEvent(
      screen.getByLabelText('Resize end'),
      new MouseEvent('pointerdown', { bubbles: true, clientY: 11 * hourHeight }),
    );

    pointer('pointermove', 12 * hourHeight);

    expect(chip().style.height).toBe(`${2 * hourHeight}px`);

    pointer('pointerup', 12 * hourHeight);

    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize.mock.calls[0]?.[0]).toMatchObject({ end: '2026-09-08T19:00:00.000Z' });
    expect(chip().style.height).toBe(`${2 * hourHeight}px`);
  });

  it('opens a popover of the whole day from a keyboard-reachable "+N more"', async () => {
    const user = userEvent.setup();

    render(
      <MonthGrid
        date={week}
        events={Array.from({ length: 5 }, (_, index) => ({
          end: '2026-09-08T18:00:00.000Z',
          id: `e${index}`,
          start: '2026-09-08T17:00:00.000Z',
          title: `Busy ${index}`,
        }))}
        mode="month"
        renderEvent={(item) => item.title}
        timeZone={timeZone}
      />,
    );

    expect(screen.queryByText('Busy 4')).toBeNull();

    const more = screen.getByRole('button', { name: '+3 more' });
    more.focus();
    await user.keyboard('{Enter}');

    const list = await screen.findByRole('dialog');

    expect(within(list).getAllByText(/^Busy \d$/)).toHaveLength(5);

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('calendar edges in Los Angeles', () => {
  const LA = 'America/Los_Angeles';
  const hourHeight = 56;
  type Event = { end?: string; id: string; start: string; title: string };

  function renderGrid(events: Event[], props: Partial<TimeGridProps<Event>>) {
    return render(
      <TimeGrid
        date="2026-03-08"
        events={events}
        hourHeight={hourHeight}
        mode="week"
        renderEvent={(item) => item.title}
        timeZone={LA}
        {...props}
      />,
    );
  }

  function drag(column: HTMLElement, fromHour: number, toHour: number) {
    column.getBoundingClientRect = () => ({ height: 24 * hourHeight, top: 0 }) as DOMRect;
    Object.defineProperty(column, 'setPointerCapture', { configurable: true, value: () => {} });
    Object.defineProperty(column, 'releasePointerCapture', { configurable: true, value: () => {} });

    act(() => {
      column.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientY: fromHour * hourHeight }),
      );
    });

    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientY: toHour * hourHeight }));
    });
  }

  it('shows a full local day on the spring-forward date in the all-day row', () => {
    renderGrid(
      [
        {
          end: '2026-03-09T07:00:00.000Z',
          id: 'd',
          start: '2026-03-08T08:00:00.000Z',
          title: 'Holiday',
        },
      ],
      {},
    );

    expect(screen.getByText('Holiday').closest('.frog-calendar__all-day')).toBeTruthy();
  });

  it('hides an event in day view that ended at the day’s first midnight', () => {
    renderGrid(
      [
        {
          end: '2026-09-09T07:00:00.000Z',
          id: 'e',
          start: '2026-09-09T05:00:00.000Z',
          title: 'Evening',
        },
      ],
      { date: '2026-09-09', mode: 'day' },
    );

    expect(screen.queryByText('Evening')).toBeNull();
  });

  it('draws a one-hour event in the repeated fall-back hour one hour tall', () => {
    renderGrid(
      [
        {
          end: '2026-11-01T09:30:00.000Z',
          id: 'r',
          start: '2026-11-01T08:30:00.000Z',
          title: 'Repeat',
        },
      ],
      { date: '2026-11-01', mode: 'day' },
    );

    const chip = screen.getByText('Repeat').closest<HTMLElement>('.frog-calendar__event');

    expect(chip?.style.height).toBe(`${hourHeight}px`);
  });

  it('creates a date-only event at noon UTC on the day dragged in Los Angeles', () => {
    const onCreate = vi.fn();

    renderGrid([], {
      date: '2026-09-08',
      dateOnly: true,
      endDateOnly: true,
      mode: 'day',
      onCreate,
    });

    drag(document.querySelector<HTMLElement>('.frog-calendar__day-column')!, 9, 10);

    expect(onCreate.mock.calls[0]?.[0]).toEqual({
      end: '2026-09-08T12:00:00.000Z',
      start: '2026-09-08T12:00:00.000Z',
    });
  });

  it('creates a date-only event at noon UTC on the day dragged in Auckland', () => {
    const onCreate = vi.fn();
    renderGrid([], { date: '2026-09-08', dateOnly: true, onCreate, timeZone: 'Pacific/Auckland' });
    const columns = [...document.querySelectorAll<HTMLElement>('.frog-calendar__day-column')];
    const header = [...document.querySelectorAll('.frog-calendar__day-name')].map(
      (node) => node.textContent,
    );

    drag(columns[header.indexOf('Tue 8')], 23, 24);

    expect(onCreate.mock.calls[0]?.[0]).toMatchObject({ start: '2026-09-08T12:00:00.000Z' });
  });
});

describe('calendar layout guards', () => {
  const at = (time: string) => `2026-09-07T${time}:00.000Z`;
  const timed = (id: string, start: string, end: string) => ({
    end: at(end),
    id,
    start: at(start),
    title: id,
  });

  const chipOf = (text: string) =>
    screen.getByText(text).closest<HTMLElement>('.frog-calendar__event')!;

  const css = [
    'packages/ui/src/calendar/calendar.css',
    'packages/ui/src/admin/views/Calendar/CalendarEvent.css',
  ]
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');

  const rule = (selector: string) =>
    css.match(new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*{([^}]*)}`))?.[1] ?? '';

  afterEach(() => vi.restoreAllMocks());

  it('keeps the chip being resized on screen when its preview would fold', () => {
    const hourHeight = 56;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const width = this.classList.contains('frog-calendar__day-columns') ? 1400 : 0;
      const height = this.classList.contains('frog-calendar__day-column') ? 24 * hourHeight : 0;

      return {
        bottom: height,
        height,
        left: 0,
        right: width,
        toJSON() {},
        top: 0,
        width,
        x: 0,
        y: 0,
      };
    });

    render(
      <TimeGrid
        date={at('12:00')}
        events={[
          timed('A', '09:00', '10:00'),
          timed('B', '09:00', '10:00'),
          timed('C', '09:00', '10:00'),
          timed('D', '10:00', '10:30'),
        ]}
        hourHeight={hourHeight}
        mode="week"
        onResize={vi.fn()}
        renderEvent={(item) => item.title}
        timeZone="UTC"
      />,
    );

    const handle = chipOf('D').querySelector<HTMLElement>('.frog-calendar__resize--start')!;
    fireEvent(handle, new MouseEvent('pointerdown', { bubbles: true, clientY: 10 * hourHeight }));

    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientY: 9.5 * hourHeight }));
    });

    expect(screen.queryByText('D')).not.toBeNull();
    expect(chipOf('D').style.top).toBe(`${9.5 * hourHeight}px`);

    const more = document.querySelector<HTMLElement>('.frog-calendar__more-chip');
    const hidden = Number(more?.textContent?.replace('+', '') ?? 0);

    expect(document.querySelectorAll('.frog-calendar__event')).toHaveLength(4 - hidden);

    fireEvent.keyDown(window, { key: 'Escape' });
  });

  it('keeps the open record on screen while another chip is resized into its overlap', () => {
    const hourHeight = 56;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const width = this.classList.contains('frog-calendar__day-columns') ? 1400 : 0;
      const height = this.classList.contains('frog-calendar__day-column') ? 24 * hourHeight : 0;

      return {
        bottom: height,
        height,
        left: 0,
        right: width,
        toJSON() {},
        top: 0,
        width,
        x: 0,
        y: 0,
      };
    });

    render(
      <TimeGrid
        date={at('12:00')}
        events={[
          timed('A', '09:00', '10:00'),
          timed('B', '09:00', '10:00'),
          timed('C', '09:00', '10:00'),
          timed('D', '10:00', '10:30'),
        ]}
        mode="week"
        onResize={vi.fn()}
        renderEvent={(item) => item.title}
        selectedId="C"
        timeZone="UTC"
      />,
    );

    const handle = chipOf('D').querySelector<HTMLElement>('.frog-calendar__resize--start')!;
    fireEvent(handle, new MouseEvent('pointerdown', { bubbles: true, clientY: 10 * hourHeight }));

    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientY: 9.5 * hourHeight }));
    });

    expect(screen.queryByText('C')).not.toBeNull();
    expect(screen.queryByText('D')).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
  });

  it('keeps read-only records undraggable inside a "+N" popover', async () => {
    const user = userEvent.setup();

    render(
      <TimeGrid
        canEdit={() => false}
        date={at('12:00')}
        events={Array.from({ length: 4 }, (_, index) =>
          timed(`Busy ${index + 1}`, '13:00', '14:00'),
        )}
        mode="week"
        renderEvent={(item) => item.title}
        timeZone="UTC"
      />,
    );

    expect(chipOf('Busy 1').getAttribute('aria-disabled')).toBe('true');

    await user.click(screen.getByRole('button', { name: '2 more' }));
    const list = await screen.findByRole('dialog');
    const chip = within(list).getByText('Busy 3').closest<HTMLElement>('.frog-calendar__event')!;

    expect(chip.getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps read-only records undraggable in a month day and its "+N more"', async () => {
    const user = userEvent.setup();

    render(
      <MonthGrid
        canEdit={() => false}
        date={at('12:00')}
        events={Array.from({ length: 5 }, (_, index) => timed(`Busy ${index}`, '13:00', '14:00'))}
        mode="month"
        renderEvent={(item) => item.title}
        timeZone="UTC"
      />,
    );

    expect(chipOf('Busy 0').getAttribute('aria-disabled')).toBe('true');

    await user.click(screen.getByRole('button', { name: '+3 more' }));
    const list = await screen.findByRole('dialog');
    const chips = list.querySelectorAll('.frog-calendar__event');

    expect(chips).toHaveLength(5);

    chips.forEach((chip) => expect(chip.getAttribute('aria-disabled')).toBe('true'));
  });

  it('never lets a clamped title break mid-word', () => {
    expect(rule('.collection-calendar__title--clamp')).not.toMatch(
      /overflow-wrap:\s*anywhere|word-break:\s*break-all/,
    );
  });

  it('lets drafts pass the pointer through to the grid under them', () => {
    expect(rule('.frog-calendar__draft')).toMatch(/pointer-events:\s*none/);
  });
});
