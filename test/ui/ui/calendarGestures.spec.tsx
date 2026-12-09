import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Calendar } from '../../../packages/ui/src/calendar/Calendar.js';

type Row = { end?: string; id: string; start: string; title: string };

const HOUR_PX = 48;
const DAY_PX = HOUR_PX * 24;
const at = (hours: number) => (hours / 24) * DAY_PX;
const rows: Row[] = [
  { end: '2026-12-09T16:00:00.000Z', id: 'standup', start: '2026-12-09T15:00:00.000Z', title: 'A' },
];

function pointer(type: string, clientY: number, init: Partial<MouseEventInit> = {}) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 10, clientY, ...init });

  return Object.assign(event, { pointerId: 1, pointerType: 'mouse' });
}

function column(view: ReturnType<typeof render>, index = 0) {
  return view.container.querySelectorAll<HTMLElement>('.frog-calendar__day-column')[index];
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

afterEach(() => vi.restoreAllMocks());

describe('calendar create gestures (112, 113)', () => {
  it('a drag from 9:00 to 10:30 shows a growing block labelled with its range, then creates it', () => {
    const onCreate = vi.fn();
    const view = calendar({ onCreate });
    const target = column(view);

    fireEvent(target, pointer('pointerdown', at(9)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(9.75)));
    });

    expect(view.container.querySelector('.frog-calendar__draft-time')?.textContent).toBe(
      '9 – 9:45a',
    );

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(10.5)));
    });

    const draft = view.container.querySelector('.frog-calendar__draft');

    expect(draft?.querySelector('.frog-calendar__draft-time')?.textContent).toBe('9 – 10:30a');
    expect(draft?.querySelector('.frog-calendar__draft-duration')?.textContent).toBe('1 h 30 m');

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(10.5)));
    });

    expect(onCreate).toHaveBeenCalledWith({
      end: '2026-12-09T15:30:00.000Z',
      start: '2026-12-09T14:00:00.000Z',
    });

    expect(view.container.querySelector('.frog-calendar__draft')).toBeNull();
  });

  it('Esc mid-drag removes the block and creates nothing', () => {
    const onCreate = vi.fn();
    const view = calendar({ onCreate });

    fireEvent(column(view), pointer('pointerdown', at(9)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(10)));
    });

    expect(view.container.querySelector('.frog-calendar__draft')).not.toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      window.dispatchEvent(pointer('pointerup', at(10)));
    });

    expect(view.container.querySelector('.frog-calendar__draft')).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('switching windows mid-drag cancels it', () => {
    const onCreate = vi.fn();
    const view = calendar({ onCreate });

    fireEvent(column(view), pointer('pointerdown', at(9)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(10)));
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(pointer('pointerup', at(10)));
    });

    expect(view.container.querySelector('.frog-calendar__draft')).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('a press that moves 3 px is a click: 30 minutes at the nearest 15', () => {
    const onCreate = vi.fn();
    const view = calendar({ onCreate });
    const y = at(9 + 50 / 60);

    fireEvent(column(view), pointer('pointerdown', y));

    act(() => {
      window.dispatchEvent(pointer('pointermove', y + 3));
      window.dispatchEvent(pointer('pointerup', y + 3));
    });

    expect(onCreate).toHaveBeenCalledWith({
      end: '2026-12-09T15:15:00.000Z',
      start: '2026-12-09T14:45:00.000Z',
    });
  });

  it('defaultDuration sets the click length, and snap does not change it', () => {
    const onCreate = vi.fn();
    const view = calendar({ defaultDuration: 60, onCreate, snap: 30 });

    fireEvent(column(view), pointer('pointerdown', at(9)));

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(9)));
    });

    expect(onCreate).toHaveBeenCalledWith({
      end: '2026-12-09T15:00:00.000Z',
      start: '2026-12-09T14:00:00.000Z',
    });
  });

  it('a click on empty grid while a panel is open creates nothing', () => {
    const onCreate = vi.fn();
    const view = calendar({ onCreate, overlayOpen: true });

    fireEvent(column(view), pointer('pointerdown', at(9)));

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(9)));
    });

    expect(onCreate).not.toHaveBeenCalled();
  });

  it('holding Alt snaps the draft to 5 minutes, and Shift to an hour', () => {
    const view = calendar();

    fireEvent(column(view), pointer('pointerdown', at(9)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(9 + 8 / 60), { altKey: true }));
    });

    expect(view.container.querySelector('.frog-calendar__draft-time')?.textContent).toBe(
      '9 – 9:10a',
    );

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(10 + 20 / 60), { shiftKey: true }));
    });

    expect(view.container.querySelector('.frog-calendar__draft-time')?.textContent).toBe('9 – 10a');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }));
    });

    expect(view.container.querySelector('.frog-calendar__draft-time')?.textContent).toBe(
      '9 – 10:15a',
    );
  });

  it('keeps a dashed pending block, titled, while its create panel is open', () => {
    const view = calendar({
      pending: { end: '2026-12-09T15:30:00.000Z', start: '2026-12-09T14:00:00.000Z' },
      pendingLabel: 'New task',
    });

    const pending = view.container.querySelector('.frog-calendar__draft--pending');

    expect(pending?.textContent).toBe('New task9 – 10:30a');
  });

  it('a click on an empty all-day cell creates the whole day', () => {
    const onCreate = vi.fn();
    const view = calendar({ onCreate });
    const cell = view.container.querySelector<HTMLElement>('.frog-calendar__all-day-cell');

    fireEvent(cell!, pointer('pointerdown', 0));
    fireEvent.click(cell!);

    expect(onCreate).toHaveBeenCalledWith({
      end: '2026-12-10T05:00:00.000Z',
      start: '2026-12-09T05:00:00.000Z',
    });
  });

  it('a click on an empty month cell creates that day', () => {
    const onCreate = vi.fn();
    const view = calendar({ mode: 'month', onCreate });
    const cell = view.container.querySelectorAll<HTMLElement>('.frog-calendar__month-cell')[17];

    fireEvent(cell, pointer('pointerdown', 0));
    fireEvent.click(cell);

    expect(onCreate).toHaveBeenCalledWith({
      end: '2026-12-17T05:00:00.000Z',
      start: '2026-12-16T05:00:00.000Z',
    });
  });
});

describe('calendar resize labels (114)', () => {
  it('shows the moving edge time beside the chip while resizing', () => {
    const onResize = vi.fn();
    const view = calendar({ onResize });
    const handle = view.container.querySelector<HTMLElement>('.frog-calendar__resize--end');

    fireEvent(handle!, pointer('pointerdown', at(11)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(11 + 45 / 60)));
    });

    expect(view.container.querySelector('.frog-calendar__edge-time')?.textContent).toBe('11:45a');

    act(() => {
      window.dispatchEvent(pointer('pointerup', at(11 + 45 / 60)));
    });

    expect(onResize).toHaveBeenCalledWith(
      expect.objectContaining({ end: '2026-12-09T16:45:00.000Z' }),
    );
  });

  it('a press and release on a resize handle without moving changes nothing', () => {
    const onResize = vi.fn();
    const view = calendar({ onResize });
    const handle = view.container.querySelector<HTMLElement>('.frog-calendar__resize--end');

    fireEvent(handle!, pointer('pointerdown', at(10 + 52 / 60)));

    act(() => {
      window.dispatchEvent(pointer('pointermove', at(10 + 52 / 60) - 2));
      window.dispatchEvent(pointer('pointerup', at(10 + 52 / 60) - 2));
    });

    expect(onResize).not.toHaveBeenCalled();
    expect(view.container.querySelector('.frog-calendar__edge-time')).toBeNull();
  });
});
