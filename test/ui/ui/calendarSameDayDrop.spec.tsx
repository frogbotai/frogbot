import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useCalendar } from '../../../packages/ui/src/calendar/useCalendar.js';

it('a date-only event dropped on the hours of its own day moves nothing', async () => {
  const onMove = vi.fn();
  const event = {
    end: '2026-10-30T12:00:00.000Z',
    id: 'trip',
    start: '2026-10-28T12:00:00.000Z',
  };

  const { result } = renderHook(() =>
    useCalendar({
      date: '2026-10-28',
      dateOnly: true,
      endDateOnly: true,
      events: [event],
      mode: 'week',
      onMove,
      timeZone: 'UTC',
    }),
  );

  const active = {
    data: { current: { cell: '2026-10-28', eventId: 'trip' } },
    id: 'trip',
    rect: { current: { initial: null, translated: null } },
  } as unknown as DragStartEvent['active'];

  const slotAt = () => ({
    end: '2026-10-28T09:15:00.000Z',
    key: '2026-10-28',
    kind: 'time' as const,
    start: '2026-10-28T09:00:00.000Z',
  });

  act(() => result.current.handlers.onDragStart({ active } as DragStartEvent));

  await act(async () => {
    await result.current.handlers.onDragEnd({
      activatorEvent: new MouseEvent('mousedown', { clientX: 10, clientY: 10 }),
      active,
      delta: { x: 0, y: 200 },
      over: { data: { current: { slotAt } } },
    } as unknown as DragEndEvent);
  });

  expect(onMove).not.toHaveBeenCalled();
});
