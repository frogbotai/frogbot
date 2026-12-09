import type { DragEndEvent } from '@dnd-kit/core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  type CalendarPlacement,
  useCalendar,
} from '../../../packages/ui/src/calendar/useCalendar.js';

type Event = { end: string; id: string; start: string };

function deferred() {
  let resolve = () => {};

  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

const drop = (
  id: string,
  cell: string,
  placement: CalendarPlacement,
  press: CalendarPlacement = placement,
) =>
  ({
    activatorEvent: { clientX: 0, clientY: 0 },
    active: { data: { current: { cell, eventId: id } }, id },
    delta: { x: 0, y: 1 },
    over: {
      data: { current: { slotAt: (_x: number, y: number) => (y === 0 ? press : placement) } },
      id: placement.key,
    },
  }) as unknown as DragEndEvent;

const day = (key: string): CalendarPlacement => ({
  end: `${key}T00:00:00.000Z`,
  key,
  kind: 'day',
  start: `${key}T00:00:00.000Z`,
});

const time = (start: string): CalendarPlacement => ({
  end: start,
  key: start.slice(0, 10),
  kind: 'time',
  start,
});

describe('a second calendar drag while the first save is pending', () => {
  const event: Event = {
    end: '2026-09-07T11:00:00.000Z',
    id: 'e',
    start: '2026-09-07T10:00:00.000Z',
  };

  const events = [event];

  const render = (
    onMove: (change: { end: string; start: string }) => Promise<void>,
    onResize = onMove,
  ) =>
    renderHook(() => useCalendar({ date: event.start, events, mode: 'month', onMove, onResize }));

  it('dragging the chip back to its original day sends that move', () => {
    const first = deferred();
    const onMove = vi.fn((_change: { end: string; start: string }) => first.promise);
    const { result } = render(onMove);

    act(() => {
      void result.current.handlers.onDragEnd(drop('e', '2026-09-07', day('2026-09-08')));
    });

    expect(result.current.events[0]?.start).toBe('2026-09-08T10:00:00.000Z');

    act(() => {
      void result.current.handlers.onDragEnd(drop('e', '2026-09-08', day('2026-09-07')));
    });

    expect(result.current.events[0]?.start).toBe('2026-09-07T10:00:00.000Z');
    expect(onMove).toHaveBeenCalledTimes(2);
    expect(onMove.mock.calls[1]?.[0].start).toBe('2026-09-07T10:00:00.000Z');
  });

  it('moving the chip one more day lands on the day it was dropped on', () => {
    const first = deferred();
    const onMove = vi.fn((_change: { end: string; start: string }) => first.promise);
    const { result } = render(onMove);

    act(() => {
      void result.current.handlers.onDragEnd(drop('e', '2026-09-07', day('2026-09-08')));
    });

    act(() => {
      void result.current.handlers.onDragEnd(drop('e', '2026-09-08', day('2026-09-09')));
    });

    expect(onMove.mock.calls[1]?.[0].start).toBe('2026-09-09T10:00:00.000Z');
    expect(result.current.events[0]?.start).toBe('2026-09-09T10:00:00.000Z');
  });

  it('a move right after a resize keeps the resized length', () => {
    const first = deferred();
    const onChange = vi.fn((_change: { end: string; start: string }) => first.promise);
    const { result } = renderHook(() =>
      useCalendar({
        date: event.start,
        events,
        mode: 'week',
        onMove: onChange,
        onResize: onChange,
      }),
    );

    act(() => {
      void result.current.handlers.resize(
        result.current.events[0],
        'end',
        '2026-09-07T12:00:00.000Z',
      );
    });

    expect(result.current.events[0]?.end).toBe('2026-09-07T12:00:00.000Z');

    act(() => {
      void result.current.handlers.onDragEnd(
        drop('e', '2026-09-07', time('2026-09-07T14:00:00.000Z'), time('2026-09-07T10:00:00.000Z')),
      );
    });

    expect(onChange.mock.calls[1]?.[0]).toMatchObject({
      end: '2026-09-07T16:00:00.000Z',
      start: '2026-09-07T14:00:00.000Z',
    });
  });
});
