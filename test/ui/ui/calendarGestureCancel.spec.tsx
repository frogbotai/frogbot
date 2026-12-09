import type { DragMoveEvent } from '@dnd-kit/core';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';
import { MonthGrid } from '../../../packages/ui/src/calendar/MonthGrid.js';
import { useCalendar } from '../../../packages/ui/src/calendar/useCalendar.js';

type Row = { end?: string; id: string; start: string; title: string };

const HOUR_PX = 48;
const DAY_PX = HOUR_PX * 24;
const at = (hours: number) => (hours / 24) * DAY_PX;
const rows: Row[] = [
  { end: '2026-12-09T16:00:00.000Z', id: 'standup', start: '2026-12-09T15:00:00.000Z', title: 'A' },
];

function pointer(
  type: string,
  clientY: number,
  init: Partial<MouseEventInit> = {},
  pointerType = 'mouse',
) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 10, clientY, ...init });

  return Object.assign(event, { pointerId: 1, pointerType });
}

const calendar = (props: Partial<Parameters<typeof Calendar<Row>>[0]> = {}) =>
  render(
    <Calendar<Row>
      date="2026-12-09T17:00:00.000Z"
      events={rows}
      mode="day"
      onCreate={vi.fn()}
      onNavigate={vi.fn()}
      onSetMode={vi.fn()}
      renderEvent={(row) => row.title}
      timeZone="America/New_York"
      width={1000}
      {...props}
    />,
  );

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () =>
      ({
        bottom: DAY_PX,
        height: DAY_PX,
        left: 0,
        right: 200,
        top: 0,
        width: 200,
        x: 0,
        y: 0,
      }) as DOMRect,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('calendar gesture cancel and close-first rules', () => {
  it('cancels a resize when the tab hides or the window resizes', () => {
    const onResize = vi.fn();
    const view = calendar({ onResize });
    const handle = view.container.querySelector<HTMLElement>('.frog-calendar__resize--end');
    fireEvent(handle!, pointer('pointerdown', at(11)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(11.75)));
    });

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('resize'));
    });

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });

    expect(view.container.querySelector('.frog-calendar__edge-time')).toBeNull();

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(11.75)));
    });

    expect(onResize).not.toHaveBeenCalled();
  });

  it('leaves no window listeners behind after a long-press create', () => {
    vi.useFakeTimers();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const onCreate = vi.fn();
    const view = calendar({ onCreate });
    const col = view.container.querySelector<HTMLElement>('.frog-calendar__day-column')!;
    add.mockClear();
    remove.mockClear();
    fireEvent(col, pointer('pointerdown', at(9), {}, 'touch'));

    act(() => {
      vi.advanceTimersByTime(450);
    });

    expect(view.container.querySelector('.frog-calendar__draft')).not.toBeNull();

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(10), {}, 'touch'));
    });

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(10), {}, 'touch'));
    });

    expect(onCreate).toHaveBeenCalledTimes(1);

    const live = new Map<string, number>();

    for (const [type] of add.mock.calls) live.set(String(type), (live.get(String(type)) ?? 0) + 1);

    for (const [type] of remove.mock.calls) {
      live.set(String(type), (live.get(String(type)) ?? 0) - 1);
    }

    const leaked = [...live].filter(([, n]) => n > 0);

    expect(leaked).toEqual([]);
  });

  it('only closes an open "+N" popover when an empty month cell is clicked', async () => {
    vi.restoreAllMocks();
    const user = userEvent.setup();
    const onCreate = vi.fn();

    render(
      <MonthGrid
        date="2026-09-07T12:00:00.000Z"
        events={Array.from({ length: 5 }, (_, index) => ({
          end: '2026-09-08T18:00:00.000Z',
          id: `e${index}`,
          start: '2026-09-08T17:00:00.000Z',
          title: `Busy ${index}`,
        }))}
        mode="month"
        onCreate={onCreate}
        renderEvent={(item) => item.title}
        timeZone="UTC"
      />,
    );

    const more = screen.getByRole('button', { name: '+3 more' });
    await user.click(more);
    await screen.findByRole('dialog');
    const cell = document.querySelectorAll<HTMLElement>('.frog-calendar__month-cell')[20];
    await user.click(cell);

    expect(onCreate).not.toHaveBeenCalled();
  });
});

function BesidePanel({ mode, onCreate }: { mode: 'day' | 'month'; onCreate: () => void }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const close = () => flushSync(() => setOpen(false));
    document.addEventListener('pointerdown', close, true);

    return () => document.removeEventListener('pointerdown', close, true);
  }, []);

  return (
    <Calendar<Row>
      date="2026-12-09T17:00:00.000Z"
      events={rows}
      mode={mode}
      onCreate={onCreate}
      onNavigate={vi.fn()}
      onSetMode={vi.fn()}
      overlayOpen={open}
      renderEvent={(row) => row.title}
      timeZone="America/New_York"
      width={1000}
    />
  );
}

describe('a press that closes a panel', () => {
  it('creates nothing on the time grid, even though the panel closes before the grid hears it', () => {
    const onCreate = vi.fn();
    const view = render(<BesidePanel mode="day" onCreate={onCreate} />);
    const column = view.container.querySelector<HTMLElement>('.frog-calendar__day-column')!;

    fireEvent(column, pointer('pointerdown', at(14)));

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(14)));
    });

    expect(onCreate).not.toHaveBeenCalled();
    expect(view.container.querySelector('.frog-calendar__draft')).toBeNull();
  });

  it('creates nothing in an empty month cell', async () => {
    const onCreate = vi.fn();
    const user = userEvent.setup();
    render(<BesidePanel mode="month" onCreate={onCreate} />);

    await user.click(document.querySelectorAll<HTMLElement>('.frog-calendar__month-cell')[20]);

    expect(onCreate).not.toHaveBeenCalled();
  });
});

describe('move grab', () => {
  type Ev = { end: string; id: string; start: string };
  const event: Ev = { end: '2026-09-07T11:00:00.000Z', id: 'e', start: '2026-09-07T10:00:00.000Z' };
  const column = (key: string) => ({
    slotAt: (_x: number, y: number) => {
      const start = new Date(Date.parse(`${key}T00:00:00.000Z`) + y * 60_000).toISOString();

      return { end: start, key, kind: 'time' as const, start };
    },
  });

  const drag = (key: string, dx: number, dy: number) =>
    ({
      activatorEvent: { clientX: 0, clientY: 630 },
      active: { data: { current: { cell: '2026-09-07', eventId: 'e' } }, id: 'e' },
      delta: { x: dx, y: dy },
      over: { data: { current: column(key) }, id: `time-${key}` },
    }) as unknown as DragMoveEvent;

  const setup = () => {
    const onMove = vi.fn();
    const hook = renderHook(() =>
      useCalendar<Ev>({
        date: '2026-09-07T12:00:00.000Z',
        events: [event],
        mode: 'week',
        onMove,
        timeZone: 'UTC',
      }),
    );

    return { hook, onMove };
  };

  it('keeps the press offset when the drag reaches the next day after its first move', async () => {
    const { hook, onMove } = setup();
    act(() => hook.result.current.handlers.onDragMove(drag('2026-09-07', 0, 10)));
    act(() => hook.result.current.handlers.onDragMove(drag('2026-09-08', 150, 0)));

    expect(hook.result.current.placement?.start).toBe('2026-09-08T10:00:00.000Z');

    await act(() => hook.result.current.handlers.onDragEnd(drag('2026-09-08', 150, 0)));

    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ start: '2026-09-08T10:00:00.000Z' }),
    );
  });

  it('keeps the press offset when the first move is already over the next day', async () => {
    const { hook, onMove } = setup();
    act(() => hook.result.current.handlers.onDragMove(drag('2026-09-08', 150, 0)));

    expect(hook.result.current.placement?.start).toBe('2026-09-08T10:00:00.000Z');

    await act(() => hook.result.current.handlers.onDragEnd(drag('2026-09-08', 150, 0)));

    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ start: '2026-09-08T10:00:00.000Z' }),
    );
  });

  it('redraws at the calendar step when Alt is let go mid-move, and drops there', async () => {
    const { hook, onMove } = setup();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, key: 'Alt' }));
    });

    act(() => hook.result.current.handlers.onDragMove(drag('2026-09-07', 0, 8)));

    expect(hook.result.current.placement?.start).toBe('2026-09-07T10:10:00.000Z');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { altKey: false, key: 'Alt' }));
    });

    expect(hook.result.current.placement?.start).toBe('2026-09-07T10:15:00.000Z');

    await act(() => hook.result.current.handlers.onDragEnd(drag('2026-09-07', 0, 8)));

    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ start: '2026-09-07T10:15:00.000Z' }),
    );
  });
});
