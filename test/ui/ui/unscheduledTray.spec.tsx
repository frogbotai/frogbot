import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  UnscheduledButton,
  UnscheduledTray,
} from '../../../packages/ui/src/admin/views/unscheduled/UnscheduledTray.js';
import { useTrayDrag } from '../../../packages/ui/src/admin/views/unscheduled/useTrayDrag.js';
import { Timeline, type TimelineItem, type TimelineProps } from '../../../packages/ui/src/index.js';

type Task = TimelineItem & { band: string; title: string };

type Row = { band: string; id: string; title: string };

const DAY_WIDTH = 50;
const BAND_TOP: Record<string, number> = { mobile: 150, web: 50 };

function pointer(target: Element | Window, type: string, x: number, y: number, kind = 'mouse') {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });

  Object.defineProperty(event, 'pointerType', { value: kind });
  fireEvent(target, event);
}

function renderTimeline(props: Partial<TimelineProps<Task>> = {}) {
  return render(
    <Timeline<Task>
      bands={[
        { key: 'web', label: 'Website' },
        { key: 'mobile', label: 'Mobile' },
      ]}
      date="2026-06-14"
      getBand={(task) => task.band}
      items={[]}
      mode="week"
      renderBar={(task) => task.title}
      timeZone="UTC"
      {...props}
    />,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-17T12:00:00.000Z'), toFake: ['Date'] });

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (!this.classList.contains('frog-timeline__track')) {
      return { bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0, x: 0, y: 0 } as DOMRect;
    }

    const top = BAND_TOP[this.dataset.band ?? ''] ?? 0;
    const width = DAY_WIDTH * 56;

    return {
      bottom: top + 100,
      height: 100,
      left: 0,
      right: width,
      top,
      width,
      x: 0,
      y: top,
    } as DOMRect;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('timeline drop from the tray (308)', () => {
  it('a drag over a band shows the mode’s create length there and reports the dates', () => {
    const onDropTarget = vi.fn();
    const { container } = renderTimeline({ dropping: { x: 175, y: 160 }, onDropTarget });

    expect(onDropTarget).toHaveBeenLastCalledWith({
      band: 'mobile',
      range: { end: '2026-06-21T12:00:00.000Z', start: '2026-06-17T12:00:00.000Z' },
    });

    const ghost = container.querySelector<HTMLElement>(
      '.frog-timeline__track[data-band="mobile"] .frog-timeline__ghost',
    );

    expect(ghost?.style.transform).toBe(`translateX(${3 * DAY_WIDTH}px)`);
    expect(screen.getByRole('status').textContent).toBe('Jun 17 – Jun 21');
  });

  it('at Quarter the drop covers 15 days, and off the tracks there is no target', () => {
    const onDropTarget = vi.fn();
    const { rerender } = renderTimeline({
      dropping: { x: 10, y: 60 },
      mode: 'quarter',
      onDropTarget,
    });

    expect(onDropTarget.mock.lastCall?.[0]).toMatchObject({ band: 'web' });

    rerender(
      <Timeline<Task>
        bands={[
          { key: 'web', label: 'Website' },
          { key: 'mobile', label: 'Mobile' },
        ]}
        date="2026-06-14"
        dropping={{ x: 10, y: 400 }}
        getBand={(task) => task.band}
        items={[]}
        mode="quarter"
        onDropTarget={onDropTarget}
        renderBar={(task) => task.title}
        timeZone="UTC"
      />,
    );

    expect(onDropTarget).toHaveBeenLastCalledWith(undefined);
  });

  it('shows header actions and an aside beside the tracks', () => {
    const { container } = renderTimeline({
      actions: <button type="button">Unscheduled (3)</button>,
      aside: <aside className="frog-tray">tray</aside>,
    });

    expect(container.querySelector('.frog-calendar__header')?.textContent).toContain(
      'Unscheduled (3)',
    );

    expect(container.querySelector('.frog-timeline__frame > .frog-tray')).not.toBeNull();
  });
});

describe('unscheduled tray (116, 308)', () => {
  const rows: Row[] = [
    ...Array.from({ length: 6 }, (_, index) => ({
      band: 'web',
      id: `w${index}`,
      title: `Web ${index}`,
    })),
    { band: 'mobile', id: 'm1', title: 'Plan hiring' },
  ];

  const tray = (props: Partial<Parameters<typeof UnscheduledTray<Row>>[0]> = {}) =>
    render(
      <UnscheduledTray<Row>
        groupOf={(row) => row.band}
        groups={[
          { key: 'web', label: 'Website', name: 'Website' },
          { key: 'mobile', label: 'Mobile', name: 'Mobile' },
        ]}
        hasMore={false}
        loading={false}
        onClose={vi.fn()}
        onLoadMore={vi.fn()}
        onOpen={vi.fn()}
        rows={rows}
        title="Unscheduled"
        titleOf={(row) => row.title}
        {...props}
      />,
    );

  it('groups rows by band, five per group, then "Show N more"', () => {
    tray();

    expect(screen.getAllByRole('heading', { level: 3 }).map((item) => item.textContent)).toEqual([
      'Website',
      'Mobile',
    ]);

    expect(screen.queryByText('Web 5')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }));

    expect(screen.getByText('Web 5')).not.toBeNull();
  });

  it('a click or Enter on a row opens it', () => {
    const onOpen = vi.fn();

    tray({ onOpen });
    fireEvent.click(screen.getByRole('button', { name: 'Plan hiring' }));

    expect(onOpen).toHaveBeenCalledWith(rows[6], expect.anything());
  });

  it('shows five skeleton rows while loading, and "Everything has a date." when empty', () => {
    const { container, rerender } = tray({ loading: true, rows: [] });

    expect(container.querySelectorAll('.frog-tray__skeleton')).toHaveLength(5);

    rerender(
      <UnscheduledTray<Row>
        hasMore={false}
        loading={false}
        onClose={vi.fn()}
        onLoadMore={vi.fn()}
        onOpen={vi.fn()}
        rows={[]}
        title="Unscheduled"
        titleOf={(row) => row.title}
      />,
    );

    expect(screen.getByText('Everything has a date.')).not.toBeNull();
  });

  it('the button reads Unscheduled (N), hides at zero and stays while the tray is open', () => {
    const { rerender } = render(<UnscheduledButton count={0} onToggle={vi.fn()} open={false} />);

    expect(screen.queryByRole('button')).toBeNull();

    rerender(<UnscheduledButton count={120} onToggle={vi.fn()} open={false} />);

    expect(screen.getByRole('button').textContent).toBe('Unscheduled (99+)');

    rerender(<UnscheduledButton count={0} onToggle={vi.fn()} open />);

    expect(screen.getByRole('button', { pressed: true }).textContent).toBe('Unscheduled');
  });
});

function DragProbe({ onDrop }: { onDrop: (drag: unknown) => void }) {
  const drag = useTrayDrag({ onDrop });

  return (
    <button
      data-dragging={drag.drag ? '' : undefined}
      onClick={() => drag.clicked()}
      onPointerDown={(event) => drag.press('m1', 'Plan hiring', event)}
      type="button"
    >
      row
    </button>
  );
}

describe('tray drag (116 rule 4, 308 rule 4)', () => {
  it('a mouse drag past 4px drops with the pointer; Escape cancels', () => {
    const onDrop = vi.fn();

    render(<DragProbe onDrop={onDrop} />);
    const row = screen.getByRole('button');

    pointer(row, 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 12, 11);

    expect(row.dataset.dragging).toBeUndefined();

    pointer(window, 'pointermove', 60, 40);

    expect(row.dataset.dragging).toBe('');

    pointer(window, 'pointerup', 70, 40);

    expect(onDrop).toHaveBeenCalledWith({ id: 'm1', title: 'Plan hiring', x: 70, y: 40 });

    pointer(row, 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 60, 40);
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(row.dataset.dragging).toBeUndefined();

    pointer(window, 'pointerup', 70, 40);

    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it('a touch never drags, so a swipe scrolls the tray', () => {
    const onDrop = vi.fn();

    render(<DragProbe onDrop={onDrop} />);
    const row = screen.getByRole('button');

    pointer(row, 'pointerdown', 10, 10, 'touch');
    pointer(window, 'pointermove', 10, 90, 'touch');
    pointer(window, 'pointerup', 10, 90, 'touch');

    expect(row.dataset.dragging).toBeUndefined();
    expect(onDrop).not.toHaveBeenCalled();
  });
});
