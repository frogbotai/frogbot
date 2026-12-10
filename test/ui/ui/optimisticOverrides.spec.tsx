import type { DragEndEvent } from '@dnd-kit/core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useBoard } from '../../../packages/ui/src/board/useBoard.js';
import { useCalendar } from '../../../packages/ui/src/calendar/useCalendar.js';

type Card = { id: string; status: string };

const columns = [
  { key: 'todo', label: 'To do' },
  { key: 'done', label: 'Done' },
];

function deferred() {
  let resolve = () => {};

  let reject = (_error: unknown) => {};

  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, reject, resolve };
}

const dropOn = (id: string, over: string) =>
  ({ active: { id }, over: { id: over } }) as unknown as DragEndEvent;

describe('a dropped card stays put while its save runs', () => {
  it('keeps the card in its new column when the rows refetch mid-save', async () => {
    const save = deferred();
    const rows: Card[] = [{ id: 'a', status: 'todo' }];
    const { rerender, result } = renderHook(
      ({ current }: { current: Card[] }) =>
        useBoard({
          columns,
          getId: (row) => row.id,
          groupBy: (row) => row.status,
          onMove: () => save.promise,
          rows: current,
        }),
      { initialProps: { current: rows } },
    );

    let drop: Promise<void> | undefined;

    act(() => {
      drop = result.current.handlers.onDragEnd(dropOn('a', 'done'));
    });

    rerender({ current: [{ id: 'a', status: 'todo' }] });

    const column = (key: string) => result.current.columns.find((item) => item.key === key)!;

    expect(column('done').rows.map(({ id }) => id)).toEqual(['a']);
    expect(column('todo').rows).toHaveLength(0);

    rerender({ current: [{ id: 'a', status: 'done' }] });

    await act(async () => {
      save.resolve();
      await drop;
    });

    expect(column('done').rows.map(({ id }) => id)).toEqual(['a']);
  });

  it('returns the card to its column when its save fails', async () => {
    const save = deferred();
    const rows: Card[] = [{ id: 'a', status: 'todo' }];
    const { result } = renderHook(() =>
      useBoard({
        columns,
        getId: (row: Card) => row.id,
        groupBy: (row) => row.status,
        onMove: () => save.promise,
        rows,
      }),
    );

    let drop: Promise<void> | undefined;

    act(() => {
      drop = result.current.handlers.onDragEnd(dropOn('a', 'done'));
    });

    await act(async () => {
      save.reject(new Error('Nope'));
      await drop?.catch(() => undefined);
    });

    expect(result.current.columns.find(({ key }) => key === 'todo')!.rows).toHaveLength(1);
  });
});

describe('a moved calendar event keeps its slot until its own save settles', () => {
  const event = { end: '2026-09-07T11:00:00.000Z', id: 'e', start: '2026-09-07T10:00:00.000Z' };

  it('ignores a refetch that still carries the old times', async () => {
    const save = deferred();
    const { rerender, result } = renderHook(
      ({ events }: { events: (typeof event)[] }) =>
        useCalendar({
          date: event.start,
          events,
          mode: 'week',
          onResize: () => save.promise,
        }),
      { initialProps: { events: [event] } },
    );

    let resize: Promise<void> | undefined;

    act(() => {
      resize = result.current.handlers.resize(event, 'end', '2026-09-07T12:00:00.000Z');
    });

    rerender({ events: [{ ...event }] });

    expect(result.current.events[0]?.end).toBe('2026-09-07T12:00:00.000Z');

    rerender({ events: [{ ...event, end: '2026-09-07T12:00:00.000Z' }] });

    await act(async () => {
      save.resolve();
      await resize;
    });

    expect(result.current.events[0]?.end).toBe('2026-09-07T12:00:00.000Z');
  });

  it('keeps the second of two quick changes when the first save lands', async () => {
    const first = deferred();
    const second = deferred();
    const saves = [first.promise, second.promise];
    const events = [event];
    const { result } = renderHook(() =>
      useCalendar({
        date: event.start,
        events,
        mode: 'week',
        onResize: () => saves.shift(),
      }),
    );

    let one: Promise<void> | undefined;

    act(() => {
      one = result.current.handlers.resize(event, 'end', '2026-09-07T12:00:00.000Z');
    });

    act(() => {
      void result.current.handlers.resize(event, 'end', '2026-09-07T13:00:00.000Z');
    });

    await act(async () => {
      first.resolve();
      await one;
    });

    expect(result.current.events[0]?.end).toBe('2026-09-07T13:00:00.000Z');
  });
});
