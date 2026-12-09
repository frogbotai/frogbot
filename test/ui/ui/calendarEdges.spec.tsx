import type { DragMoveEvent, DragStartEvent } from '@dnd-kit/core';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonthGrid } from '../../../packages/ui/src/calendar/MonthGrid.js';
import { TimeGrid } from '../../../packages/ui/src/calendar/TimeGrid.js';
import { useCalendar } from '../../../packages/ui/src/calendar/useCalendar.js';
import {
  useEdgeAutoScroll,
  useEdgePaging,
} from '../../../packages/ui/src/calendar/useEdgeAutoScroll.js';

type Row = { end?: string; id: string; start: string; title: string };

const rect = (box: { bottom: number; left: number; right: number; top: number }) =>
  ({
    ...box,
    height: box.bottom - box.top,
    width: box.right - box.left,
    x: box.left,
    y: box.top,
  }) as DOMRect;

function pointer(type: string, clientX: number, clientY: number) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY });

  return Object.assign(event, { pointerId: 1, pointerType: 'mouse' });
}

function pointDaysAt(container: HTMLElement) {
  document.elementsFromPoint = (x: number) => {
    const cell = container.querySelector<HTMLElement>(
      `[data-calendar-day="2026-09-${String(x).padStart(2, '0')}"]`,
    );

    return cell ? [cell] : [];
  };
}

const barHandle = (container: HTMLElement, edge: 'end' | 'start') =>
  container.querySelector<HTMLElement>(
    `.frog-calendar__event--bar .frog-calendar__resize--${edge}`,
  )!;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('edge auto-scroll loop (115)', () => {
  it('scrolls the grid each frame near the bottom and redraws after each scroll', () => {
    const frames: FrameRequestCallback[] = [];

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);

      return frames.length;
    });

    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const node = document.createElement('div');

    vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(
      rect({ bottom: 600, left: 0, right: 800, top: 100 }),
    );

    const onFrame = vi.fn();
    const { result } = renderHook(() =>
      useEdgeAutoScroll({ onFrame, scroller: { current: node } }),
    );

    const flush = () => frames.splice(0).forEach((callback) => callback(0));

    result.current.begin({ x: 10, y: 300 });
    result.current.move({ x: 10, y: 592 });
    flush();

    expect(node.scrollTop).toBe(14);
    expect(onFrame).toHaveBeenCalledTimes(1);

    flush();

    expect(node.scrollTop).toBe(28);

    result.current.move({ x: 10, y: 400 });
    flush();

    expect(node.scrollTop).toBe(28);

    result.current.move({ x: 10, y: 592 });
    result.current.end();
    flush();

    expect(node.scrollTop).toBe(28);
    expect(frames).toHaveLength(0);
  });
});

describe('side-edge paging (115 rule 4)', () => {
  it('pages after 600 ms at a side, then every 700 ms, and never off the calendar', () => {
    vi.useFakeTimers();
    const area = document.createElement('div');

    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(
      rect({ bottom: 600, left: 100, right: 900, top: 0 }),
    );

    const onPage = vi.fn();
    const { result } = renderHook(() => useEdgePaging({ area: { current: area }, onPage }));

    document.elementsFromPoint = () => [];
    result.current.move({ x: 890, y: 300 });
    vi.advanceTimersByTime(599);

    expect(onPage).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(onPage).toHaveBeenLastCalledWith(1);

    vi.advanceTimersByTime(700);

    expect(onPage).toHaveBeenCalledTimes(2);

    result.current.move({ x: 500, y: 300 });
    vi.advanceTimersByTime(2000);

    expect(onPage).toHaveBeenCalledTimes(2);

    result.current.move({ x: 50, y: 300 });
    vi.advanceTimersByTime(2000);
    result.current.move({ x: 890, y: 700 });
    vi.advanceTimersByTime(2000);

    expect(onPage).toHaveBeenCalledTimes(2);

    result.current.move({ x: 110, y: 300 });
    vi.advanceTimersByTime(600);

    expect(onPage).toHaveBeenLastCalledWith(-1);

    result.current.end();
  });
});

describe('paging over the header arrows (115 rule 4)', () => {
  it("pages while a drag is held over this calendar's › or ‹, not another calendar's", () => {
    vi.useFakeTimers();
    const calendar = document.createElement('div');
    const other = document.createElement('div');
    const area = document.createElement('div');
    const next = document.createElement('button');
    const elsewhere = document.createElement('button');

    calendar.className = 'frog-calendar';
    other.className = 'frog-calendar';
    next.dataset.calendarPage = '1';
    elsewhere.dataset.calendarPage = '-1';
    calendar.append(next, area);
    other.append(elsewhere);
    document.body.append(calendar, other);

    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(
      rect({ bottom: 600, left: 100, right: 900, top: 100 }),
    );

    const onPage = vi.fn();
    const { result } = renderHook(() => useEdgePaging({ area: { current: area }, onPage }));

    document.elementsFromPoint = () => [elsewhere];
    result.current.move({ x: 500, y: 40 });
    vi.advanceTimersByTime(2000);

    expect(onPage).not.toHaveBeenCalled();

    document.elementsFromPoint = () => [next];
    result.current.move({ x: 500, y: 40 });
    vi.advanceTimersByTime(600);

    expect(onPage).toHaveBeenLastCalledWith(1);

    result.current.end();
    calendar.remove();
    other.remove();
  });
});

describe('moves through auto-scroll and paging', () => {
  type Ev = { end: string; id: string; start: string };
  const event: Ev = { end: '2026-09-07T11:00:00.000Z', id: 'e', start: '2026-09-07T10:00:00.000Z' };
  const column = (key: string) => ({
    slotAt: (_x: number, y: number) => {
      const start = new Date(Date.parse(`${key}T00:00:00.000Z`) + y * 60_000).toISOString();

      return { end: start, key, kind: 'time' as const, start };
    },
  });

  const active = { data: { current: { cell: '2026-09-07', eventId: 'e' } }, id: 'e' };
  const drag = (
    key: string,
    dy: number,
    source: { data: { current: Record<string, string> }; id: string } = active,
  ) =>
    ({
      activatorEvent: { clientX: 0, clientY: 630 },
      active: source,
      delta: { x: 0, y: dy },
      over: { data: { current: column(key) }, id: `time-${key}` },
    }) as unknown as DragMoveEvent;

  const start = {
    activatorEvent: { clientX: 0, clientY: 630 },
    active: { ...active, rect: { current: { initial: null, translated: null } } },
  } as unknown as DragStartEvent;

  it('places by the real pointer when a scroll has grown the drag delta', () => {
    const { result } = renderHook(() =>
      useCalendar<Ev>({ date: '2026-09-07T12:00:00.000Z', events: [event], mode: 'week' }),
    );

    act(() => result.current.handlers.onDragStart(start));
    act(() => result.current.handlers.onDragMove(drag('2026-09-07', 30)));

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 0, clientY: 690 }));
    });

    act(() => result.current.handlers.onDragMove(drag('2026-09-07', 60 + 240)));

    expect(result.current.placement?.start).toBe('2026-09-07T11:00:00.000Z');
  });

  it('still saves a move after paging leaves the record out of the loaded range', async () => {
    const onMove = vi.fn();
    const { rerender, result } = renderHook(
      ({ events }: { events: Ev[] }) =>
        useCalendar<Ev>({ date: '2026-09-07T12:00:00.000Z', events, mode: 'week', onMove }),
      { initialProps: { events: [event] } },
    );

    act(() => result.current.handlers.onDragStart(start));
    act(() => result.current.handlers.onDragMove(drag('2026-09-07', 0)));
    rerender({ events: [] });

    expect(result.current.activeEvent).toEqual(event);

    const unmounted = { data: { current: {} }, id: 'e:2026-09-07' };

    act(() => result.current.handlers.onDragMove(drag('2026-09-15', 0, unmounted)));
    await act(() => result.current.handlers.onDragEnd(drag('2026-09-15', 0, unmounted)));

    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ start: '2026-09-15T10:00:00.000Z' }),
    );
  });
});

describe('multi-day bar resize (128)', () => {
  const rows: Row[] = [
    {
      end: '2026-09-10T00:00:00.000Z',
      id: 'trip',
      start: '2026-09-08T00:00:00.000Z',
      title: 'Trip',
    },
  ];

  const month = (onResize = vi.fn()) => {
    const view = render(
      <MonthGrid<Row>
        date="2026-09-07T12:00:00.000Z"
        events={rows}
        mode="month"
        onResize={onResize}
        renderEvent={(row) => row.title}
        timeZone="UTC"
      />,
    );

    const cell = (day: string) =>
      view.container.querySelector<HTMLElement>(`[data-calendar-day="${day}"]`)!;

    document.elementsFromPoint = (x: number) => [cell(`2026-09-${String(x).padStart(2, '0')}`)];

    return { cell, onResize, view };
  };

  it('stretches a bar by its right end to the day under the pointer, with a pill', () => {
    const { cell, onResize, view } = month();
    const handle = view.container.querySelector<HTMLElement>(
      '.frog-calendar__event--bar .frog-calendar__resize--end',
    )!;

    fireEvent(handle, pointer('pointerdown', 9, 5));

    act(() => {
      window.dispatchEvent(pointer('pointermove', 11, 5));
    });

    expect(view.container.querySelector('.frog-calendar__edge-time--bar')?.textContent).toBe(
      'Sep 8 – 11 · 4 days',
    );
    expect(cell('2026-09-11').className).toContain('frog-calendar__month-cell--placing');

    act(() => {
      window.dispatchEvent(pointer('pointerup', 11, 5));
    });

    expect(onResize).toHaveBeenCalledWith(
      expect.objectContaining({ end: '2026-09-12T00:00:00.000Z', start: rows[0].start }),
    );
    expect(view.container.querySelector('.frog-calendar__edge-time--bar')).toBeNull();
  });

  it('clamps the left end at the right end and cancels on Esc', () => {
    const { onResize, view } = month();
    const handle = view.container.querySelector<HTMLElement>(
      '.frog-calendar__event--bar .frog-calendar__resize--start',
    )!;

    fireEvent(handle, pointer('pointerdown', 8, 5));

    act(() => {
      window.dispatchEvent(pointer('pointermove', 20, 5));
    });

    expect(view.container.querySelector('.frog-calendar__edge-time--bar')?.textContent).toBe(
      'Sep 9 · 1 day',
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      window.dispatchEvent(pointer('pointerup', 20, 5));
    });

    expect(onResize).not.toHaveBeenCalled();
    expect(view.container.querySelector('.frog-calendar__edge-time--bar')).toBeNull();
  });

  it('stretches date-only bars to noon UTC', () => {
    const onResize = vi.fn();
    const view = render(
      <MonthGrid<Row>
        date="2026-09-07T12:00:00.000Z"
        dateOnly
        endDateOnly
        events={[
          {
            end: '2026-09-09T12:00:00.000Z',
            id: 'trip',
            start: '2026-09-08T12:00:00.000Z',
            title: 'Trip',
          },
        ]}
        mode="month"
        onResize={onResize}
        renderEvent={(row) => row.title}
        timeZone="America/Los_Angeles"
      />,
    );

    document.elementsFromPoint = () => [
      view.container.querySelector<HTMLElement>('[data-calendar-day="2026-09-11"]')!,
    ];

    const handle = view.container.querySelector<HTMLElement>(
      '.frog-calendar__event--bar .frog-calendar__resize--end',
    )!;

    fireEvent(handle, pointer('pointerdown', 9, 5));

    act(() => {
      window.dispatchEvent(pointer('pointermove', 11, 5));
    });

    expect(view.container.querySelector('.frog-calendar__edge-time--bar')?.textContent).toBe(
      'Sep 8 – 11 · 4 days',
    );

    act(() => {
      window.dispatchEvent(pointer('pointerup', 11, 5));
    });

    expect(onResize).toHaveBeenCalledWith(
      expect.objectContaining({
        end: '2026-09-11T12:00:00.000Z',
        start: '2026-09-08T12:00:00.000Z',
      }),
    );
  });

  it('drags a date-only end onto the start day to 1 day at noon UTC', () => {
    const onResize = vi.fn();
    const view = render(
      <MonthGrid<Row>
        date="2026-09-07T12:00:00.000Z"
        dateOnly
        endDateOnly
        events={[
          {
            end: '2026-09-10T12:00:00.000Z',
            id: 'trip',
            start: '2026-09-08T12:00:00.000Z',
            title: 'Trip',
          },
        ]}
        mode="month"
        onResize={onResize}
        renderEvent={(row) => row.title}
        timeZone="America/Los_Angeles"
      />,
    );

    pointDaysAt(view.container);
    fireEvent(barHandle(view.container, 'end'), pointer('pointerdown', 10, 5));

    act(() => {
      window.dispatchEvent(pointer('pointermove', 8, 5));
    });

    expect(view.container.querySelector('.frog-calendar__edge-time--bar')?.textContent).toBe(
      'Sep 8 · 1 day',
    );

    act(() => {
      window.dispatchEvent(pointer('pointerup', 8, 5));
    });

    expect(onResize).toHaveBeenCalledWith(
      expect.objectContaining({
        end: '2026-09-08T12:00:00.000Z',
        start: '2026-09-08T12:00:00.000Z',
      }),
    );
  });

  it('makes no request when an end handle is pressed and released in place', () => {
    const onResize = vi.fn();
    const view = render(
      <TimeGrid<Row>
        date="2026-09-07T12:00:00.000Z"
        dateOnly
        endDateOnly
        events={[
          {
            end: '2026-09-08T12:00:00.000Z',
            id: 'trip',
            start: '2026-09-08T12:00:00.000Z',
            title: 'Trip',
          },
        ]}
        mode="week"
        onResize={onResize}
        renderEvent={(row) => row.title}
        timeZone="America/Los_Angeles"
      />,
    );

    pointDaysAt(view.container);
    fireEvent(barHandle(view.container, 'end'), pointer('pointerdown', 8, 5));

    act(() => {
      window.dispatchEvent(pointer('pointerup', 8, 5));
    });

    expect(onResize).not.toHaveBeenCalled();
  });

  it('a held touch on a handle never also starts a move', () => {
    vi.useFakeTimers();
    const { view } = month();
    const handle = view.container.querySelector<HTMLElement>(
      '.frog-calendar__event--bar .frog-calendar__resize--end',
    )!;

    fireEvent(handle, Object.assign(pointer('pointerdown', 9, 5), { pointerType: 'touch' }));
    fireEvent.touchStart(handle, { touches: [{ clientX: 9, clientY: 5 }] });

    act(() => {
      vi.advanceTimersByTime(450);
    });

    expect(view.container.querySelector('.frog-calendar__event--dragging')).toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
  });

  it('gives a bar no handles without an end field or edit rights', () => {
    const view = render(
      <MonthGrid<Row>
        canResize={false}
        date="2026-09-07T12:00:00.000Z"
        events={rows}
        mode="month"
        renderEvent={(row) => row.title}
        timeZone="UTC"
      />,
    );

    expect(
      view.container.querySelector('.frog-calendar__event--bar .frog-calendar__resize'),
    ).toBeNull();
  });
});
