import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { edgeScrollDelta } from '../../../packages/ui/src/calendar/useEdgeAutoScroll.js';
import { Timeline, type TimelineItem, type TimelineProps } from '../../../packages/ui/src/index.js';

type Task = TimelineItem & { band: string; title: string };

const DAY_WIDTH = 50;
const SCROLL_RIGHT = 600;

const tasks: Task[] = [
  {
    band: 'web',
    end: '2026-06-18T17:00:00.000Z',
    id: 'copy',
    start: '2026-06-15T17:00:00.000Z',
    title: 'Write copy',
  },
];

function renderTimeline(props: Partial<TimelineProps<Task>> = {}) {
  return render(
    <Timeline<Task>
      bands={[
        { key: 'web', label: 'Website' },
        { key: 'mobile', label: 'Mobile' },
      ]}
      date="2026-06-14"
      getBand={(task) => task.band}
      items={tasks}
      mode="week"
      renderBar={(task) => task.title}
      timeZone="UTC"
      {...props}
    />,
  );
}

function pointer(target: Element | Window, type: string, clientX: number) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 100 });

  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  fireEvent(target, event);
}

const frames: FrameRequestCallback[] = [];

const flush = (count: number) => {
  for (let index = 0; index < count; index += 1) {
    act(() => frames.splice(0).forEach((callback) => callback(0)));
  }
};

beforeEach(() => {
  frames.length = 0;
  vi.useFakeTimers({ now: new Date('2026-06-17T12:00:00.000Z'), toFake: ['Date'] });

  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback);

    return frames.length;
  });

  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const track = this.classList.contains('frog-timeline__track');
    const width = track
      ? DAY_WIDTH * 56
      : this.classList.contains('frog-timeline__scroll')
        ? SCROLL_RIGHT
        : 0;

    const left = track ? -(this.closest('.frog-timeline__scroll')?.scrollLeft ?? 0) : 0;

    return {
      bottom: 400,
      height: 400,
      left,
      right: left + width,
      top: 0,
      width,
      x: left,
      y: 0,
    } as DOMRect;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('timeline edge auto-scroll (309)', () => {
  it('a bar dragged to the right edge scrolls the track, and the move counts the scrolled days', () => {
    const onMove = vi.fn();
    const { container } = renderTimeline({ onMove });
    const scroller = container.querySelector('.frog-timeline__scroll') as HTMLElement;
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;

    pointer(bar, 'pointerdown', 100);
    pointer(window, 'pointermove', 120);
    pointer(window, 'pointermove', SCROLL_RIGHT - 10);
    flush(4);

    expect(scroller.scrollLeft).toBe(4 * 13);

    pointer(window, 'pointerup', SCROLL_RIGHT - 10);

    const days = Math.round((SCROLL_RIGHT - 10 - 100 + 4 * 13) / DAY_WIDTH);

    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({
        start: new Date(Date.parse('2026-06-15T17:00:00.000Z') + days * 86_400_000).toISOString(),
      }),
    );

    flush(1);

    expect(scroller.scrollLeft).toBe(4 * 13);
  });

  it('a drawn create keeps growing while the track scrolls under a still pointer', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ onCreate });
    const scroller = container.querySelector('.frog-timeline__scroll') as HTMLElement;
    const lane = container.querySelector(
      '.frog-timeline__track[data-band="mobile"]',
    ) as HTMLElement;

    pointer(lane, 'pointerdown', 110);
    pointer(window, 'pointermove', 130);
    pointer(window, 'pointermove', SCROLL_RIGHT - 10);
    flush(8);

    expect(scroller.scrollLeft).toBe(8 * 13);

    pointer(window, 'pointerup', SCROLL_RIGHT - 10);

    const last = Math.floor((SCROLL_RIGHT - 10 + 8 * 13) / DAY_WIDTH);

    expect(onCreate).toHaveBeenCalledWith(
      {
        end: new Date(Date.parse('2026-06-14T12:00:00.000Z') + last * 86_400_000).toISOString(),
        start: '2026-06-16T12:00:00.000Z',
      },
      'mobile',
    );
  });

  it('the sticky band column is not an edge: a pointer just right of it scrolls back', () => {
    const { container } = renderTimeline({ onMove: vi.fn() });
    const scroller = container.querySelector('.frog-timeline__scroll') as HTMLElement;
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;
    const track = container.querySelector('.frog-timeline__track') as HTMLElement;

    Object.defineProperty(track, 'offsetLeft', { configurable: true, value: 200 });
    scroller.scrollLeft = 100;

    pointer(bar, 'pointerdown', 300);
    pointer(window, 'pointermove', 280);
    pointer(window, 'pointermove', 210);
    flush(2);

    expect(scroller.scrollLeft).toBeLessThan(100);
  });

  it('a pointer past the left edge, over the band column, scrolls at full speed like the right', () => {
    const area = { bottom: 400, left: 200, right: SCROLL_RIGHT, top: 0 };

    expect(edgeScrollDelta(area, { x: 500, y: 0 }, { x: SCROLL_RIGHT + 5, y: 0 }, 'x')).toBe(18);
    expect(edgeScrollDelta(area, { x: 300, y: 0 }, { x: 150, y: 0 }, 'x')).toBe(-18);
  });

  it('a bar dragged left onto the band labels scrolls the track back', () => {
    const { container } = renderTimeline({ onMove: vi.fn() });
    const scroller = container.querySelector('.frog-timeline__scroll') as HTMLElement;
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;
    const track = container.querySelector('.frog-timeline__track') as HTMLElement;

    Object.defineProperty(track, 'offsetLeft', { configurable: true, value: 200 });
    scroller.scrollLeft = 300;

    pointer(bar, 'pointerdown', 400);
    pointer(window, 'pointermove', 380);
    pointer(window, 'pointermove', 150);
    flush(3);

    expect(scroller.scrollLeft).toBeLessThan(300);
  });
});
