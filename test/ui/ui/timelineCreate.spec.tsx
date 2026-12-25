import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Timeline, type TimelineItem, type TimelineProps } from '../../../packages/ui/src/index.js';

type Task = TimelineItem & { band: string; title: string };

const tasks: Task[] = [
  {
    band: 'web',
    end: '2026-06-18T17:00:00.000Z',
    id: 'copy',
    start: '2026-06-15T17:00:00.000Z',
    title: 'Write copy',
  },
];

const DAY_WIDTH = 50;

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

function pointer(
  target: Element | Window,
  type: string,
  clientX: number,
  pointerType = 'mouse',
  init: MouseEventInit = {},
) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX, ...init });

  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(target, event);
}

const track = (container: HTMLElement, band: string) =>
  container.querySelector<HTMLElement>(`.frog-timeline__track[data-band="${band}"]`) as HTMLElement;

const ghost = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('.frog-timeline__ghost');

const ghostDays = (element: HTMLElement) => ({
  first: Number(/translateX\(([-\d.]+)px\)/.exec(element.style.transform)?.[1]) / DAY_WIDTH,
  length: (Number.parseFloat(element.style.width) + 4) / DAY_WIDTH,
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-17T12:00:00.000Z'), toFake: ['Date'] });

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const width = this.classList.contains('frog-timeline__track') ? DAY_WIDTH * 56 : 0;

    return { bottom: 0, height: 0, left: 0, right: width, top: 0, width, x: 0, y: 0 } as DOMRect;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('timeline create (310)', () => {
  it('hovering empty track at Week shows a 5-day ghost from the day under the pointer', () => {
    const { container } = renderTimeline({ onCreate: vi.fn() });

    pointer(track(container, 'mobile'), 'pointermove', 3 * DAY_WIDTH + 10);

    const shown = ghost(container) as HTMLElement;

    expect(shown.dataset.kind).toBe('hover');
    expect(ghostDays(shown)).toEqual({ first: 3, length: 5 });
  });

  it('shows no ghost at Month, nor over a bar, nor without create access', () => {
    const month = renderTimeline({ mode: 'month', onCreate: vi.fn() });

    pointer(track(month.container, 'mobile'), 'pointermove', 40);

    expect(ghost(month.container)).toBeNull();

    month.unmount();

    const over = renderTimeline({ onCreate: vi.fn() });

    pointer(screen.getByText('Write copy'), 'pointermove', 2 * DAY_WIDTH);

    expect(ghost(over.container)).toBeNull();

    over.unmount();

    const none = renderTimeline();

    pointer(track(none.container, 'mobile'), 'pointermove', 40);

    expect(ghost(none.container)).toBeNull();
  });

  it('a click creates the mode’s default length on the band, at noon', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ mode: 'quarter', onCreate });

    pointer(track(container, 'mobile'), 'pointerdown', 2);
    pointer(window, 'pointerup', 3);

    expect(onCreate).toHaveBeenCalledWith(
      { end: '2026-06-28T12:00:00.000Z', start: '2026-06-14T12:00:00.000Z' },
      'mobile',
    );
  });

  it('while paused, such as with the record panel open, a press creates nothing even if it ends after the pause', () => {
    const onCreate = vi.fn();
    const props = { createPaused: true, onCreate };
    const { container, rerender } = renderTimeline(props);

    pointer(track(container, 'mobile'), 'pointermove', 3 * DAY_WIDTH + 10);

    expect(ghost(container)).toBeNull();

    pointer(track(container, 'mobile'), 'pointerdown', 3 * DAY_WIDTH + 10);

    rerender(
      <Timeline<Task>
        bands={[
          { key: 'web', label: 'Website' },
          { key: 'mobile', label: 'Mobile' },
        ]}
        createPaused={false}
        date="2026-06-14"
        getBand={(task) => task.band}
        items={tasks}
        mode="week"
        onCreate={onCreate}
        renderBar={(task) => task.title}
        timeZone="UTC"
      />,
    );

    pointer(window, 'pointerup', 3 * DAY_WIDTH + 10);

    expect(onCreate).not.toHaveBeenCalled();
  });

  it('a drag draws whole days with their dates in a chip, and creates that range', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ onCreate });
    const lane = track(container, 'mobile');

    pointer(lane, 'pointerdown', 4 * DAY_WIDTH + 10);
    pointer(window, 'pointermove', 5 * DAY_WIDTH);
    pointer(window, 'pointermove', 6 * DAY_WIDTH + 20);

    const drawn = ghost(container) as HTMLElement;

    expect(drawn.dataset.kind).toBe('draw');
    expect(ghostDays(drawn)).toEqual({ first: 4, length: 3 });
    expect(container.querySelector('.frog-timeline__drag-chip')?.textContent).toBe(
      'Jun 18 – Jun 20',
    );
    expect(container.querySelector('.frog-timeline__scale-hover[data-active]')).not.toBeNull();

    pointer(window, 'pointerup', 6 * DAY_WIDTH + 20);

    expect(onCreate).toHaveBeenCalledWith(
      { end: '2026-06-20T12:00:00.000Z', start: '2026-06-18T12:00:00.000Z' },
      'mobile',
    );
    expect(ghost(container)).toBeNull();
  });

  it('Escape cancels a drawn range and creates nothing', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ onCreate });

    pointer(track(container, 'mobile'), 'pointerdown', 10);
    pointer(window, 'pointermove', 3 * DAY_WIDTH);
    fireEvent.keyDown(window, { key: 'Escape' });
    pointer(window, 'pointerup', 3 * DAY_WIDTH);

    expect(onCreate).not.toHaveBeenCalled();
    expect(ghost(container)).toBeNull();
  });

  it('switching windows cancels a drawn range and creates nothing', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ onCreate });

    pointer(track(container, 'mobile'), 'pointerdown', 10);
    pointer(window, 'pointermove', 3 * DAY_WIDTH);

    expect(ghost(container)?.dataset.kind).toBe('draw');

    fireEvent.blur(window);

    expect(ghost(container)).toBeNull();

    pointer(window, 'pointermove', 4 * DAY_WIDTH);
    pointer(window, 'pointerup', 4 * DAY_WIDTH);

    expect(ghost(container)).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('a touch never draws: a swipe creates nothing', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ onCreate });

    pointer(track(container, 'mobile'), 'pointerdown', 10, 'touch');
    pointer(window, 'pointermove', 3 * DAY_WIDTH, 'touch');
    pointer(window, 'pointerup', 3 * DAY_WIDTH, 'touch');

    expect(onCreate).not.toHaveBeenCalled();
  });

  it('a placeholder holds the create’s days as a dashed outline', () => {
    const { container } = renderTimeline({
      onCreate: vi.fn(),
      placeholder: {
        band: 'mobile',
        range: { end: '2026-06-20T12:00:00.000Z', start: '2026-06-18T12:00:00.000Z' },
      },
    });

    const held = track(container, 'mobile').querySelector<HTMLElement>(
      '.frog-timeline__ghost[data-kind="placeholder"]',
    ) as HTMLElement;

    expect(ghostDays(held)).toEqual({ first: 4, length: 3 });
  });

  it('a click on a folded band opens it and creates there', () => {
    const onCreate = vi.fn();
    const onToggleBand = vi.fn();
    const { container } = renderTimeline({ collapsed: ['mobile'], onCreate, onToggleBand });

    pointer(track(container, 'mobile'), 'pointerdown', 10);
    pointer(window, 'pointerup', 10);

    expect(onToggleBand).toHaveBeenCalledWith('mobile', false);
    expect(onCreate).toHaveBeenCalledWith(expect.any(Object), 'mobile');
  });
});

describe('timeline drag feedback (309)', () => {
  it('shows the new range in a chip, an outline where the bar started, and tints the day row', () => {
    const { container } = renderTimeline({ onMove: vi.fn() });
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;

    pointer(bar, 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + 2 * DAY_WIDTH + 10);

    expect(container.querySelector('.frog-timeline__ghost[data-kind="origin"]')).not.toBeNull();
    expect(container.querySelector('.frog-timeline__drag-chip')?.textContent).toBe(
      'Jun 17 – Jun 20',
    );
    expect(container.querySelector('.frog-timeline__scale-hover[data-active]')).not.toBeNull();

    pointer(window, 'pointerup', 100 + 2 * DAY_WIDTH + 10);

    expect(container.querySelector('.frog-timeline__drag-chip')).toBeNull();
  });

  it('a resize chip shows the moved edge’s day and the length', () => {
    const { container } = renderTimeline({ onResize: vi.fn() });
    const edge = screen
      .getByText('Write copy')
      .closest('.frog-timeline__bar')
      ?.querySelector('[data-edge="end"]') as HTMLElement;

    pointer(edge, 'pointerdown', 200);
    pointer(window, 'pointermove', 200 + DAY_WIDTH + 5);

    expect(container.querySelector('.frog-timeline__drag-chip')?.textContent).toBe(
      'Jun 19 · 5 days',
    );
  });

  const early: Task[] = [
    {
      band: 'web',
      end: '2026-06-18T17:00:00.000Z',
      id: 'early',
      start: '2026-06-08T17:00:00.000Z',
      title: 'Started last week',
    },
  ];

  const chipText = (container: HTMLElement) =>
    container.querySelector('.frog-timeline__drag-chip')?.textContent;

  const barOf = (title: string) =>
    screen.getByText(title).closest('.frog-timeline__bar') as HTMLElement;

  it('moving a bar that starts before the range shows its real new dates', () => {
    const { container } = renderTimeline({ items: early, onMove: vi.fn() });

    pointer(barOf('Started last week'), 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + DAY_WIDTH + 5);

    expect(chipText(container)).toBe('Jun 9 – Jun 19');
  });

  it('resizing a bar that starts before the range shows its real length', () => {
    const { container } = renderTimeline({ items: early, onResize: vi.fn() });
    const edge = barOf('Started last week').querySelector('[data-edge="end"]') as HTMLElement;

    pointer(edge, 'pointerdown', 200);
    pointer(window, 'pointermove', 200 + DAY_WIDTH + 5);

    expect(chipText(container)).toBe('Jun 19\u00a0·\u00a012\u00a0days');
  });

  it('snaps to whole days at every mode, so a Quarter move can land on any day', () => {
    const onMove = vi.fn();

    renderTimeline({ date: '2026-06-01', mode: 'quarter', onMove });
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;
    const day = (DAY_WIDTH * 56) / 365;

    pointer(bar, 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + 3.4 * day);
    pointer(window, 'pointerup', 100 + 3.4 * day);

    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ start: '2026-06-18T17:00:00.000Z' }),
    );
  });

  it('a touch on a phone never drags a bar', () => {
    const onMove = vi.fn();

    vi.stubGlobal('matchMedia', widthQuery(390));

    const { container } = renderTimeline({ onMove });
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;

    pointer(bar, 'pointerdown', 100, 'touch');
    pointer(window, 'pointermove', 300, 'touch');
    pointer(window, 'pointerup', 300, 'touch');

    expect(container.querySelector('.frog-timeline__drag-chip')).toBeNull();
    expect(onMove).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});

const widthQuery = (width: number) => (query: string) => {
  const max = /max-width:\s*(\d+)px/.exec(query);

  return {
    matches: max ? width <= Number(max[1]) : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  };
};

describe('timeline create edges (309, 310, 314)', () => {
  it('a click near the range end still creates the mode’s default length', () => {
    const onCreate = vi.fn();
    const { container } = renderTimeline({ onCreate });

    pointer(track(container, 'mobile'), 'pointerdown', 54 * DAY_WIDTH + 2);
    pointer(window, 'pointerup', 54 * DAY_WIDTH + 3);

    const [range] = onCreate.mock.calls[0];
    const days = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;

    expect(days).toBe(5);
  });

  it('at 768px, a tablet width, a touch still drags a bar', () => {
    const onMove = vi.fn();

    vi.stubGlobal('matchMedia', widthQuery(768));

    renderTimeline({ onMove });
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;

    pointer(bar, 'pointerdown', 100, 'touch');
    pointer(window, 'pointermove', 300, 'touch');
    pointer(window, 'pointerup', 300, 'touch');

    expect(onMove).toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it('no create ghost appears on another band while a bar is being dragged', () => {
    const { container } = renderTimeline({ onCreate: vi.fn(), onMove: vi.fn() });
    const bar = screen.getByText('Write copy').closest('.frog-timeline__bar') as HTMLElement;

    pointer(bar, 'pointerdown', 3 * DAY_WIDTH);
    pointer(window, 'pointermove', 5 * DAY_WIDTH);
    pointer(track(container, 'mobile'), 'pointermove', 5 * DAY_WIDTH);

    expect(container.querySelector('.frog-timeline__ghost[data-kind="hover"]')).toBeNull();

    pointer(window, 'pointerup', 5 * DAY_WIDTH);
  });

  it('the fill height leaves room for the padding and borders below the timeline', () => {
    document.body.style.margin = '0';

    const { container } = render(
      <div style={{ borderBottom: '1px solid', paddingBottom: '24px' }}>
        <div style={{ marginBottom: '16px' }}>
          <Timeline<Task>
            date="2026-06-14"
            items={tasks}
            mode="week"
            renderBar={(task) => task.title}
            timeZone="UTC"
          />
        </div>
      </div>,
    );

    const scroll = container.querySelector<HTMLElement>('.frog-timeline__scroll') as HTMLElement;

    expect(scroll.style.getPropertyValue('--frog-timeline-below')).toBe('41px');

    document.body.style.margin = '';
  });

  it('the fill height follows content that appears above the timeline', () => {
    let top = 100;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('frog-timeline__scroll')) {
        return { bottom: 0, height: 0, left: 0, right: 0, top, width: 0, x: 0, y: top } as DOMRect;
      }

      const width = this.classList.contains('frog-timeline__track') ? DAY_WIDTH * 56 : 0;

      return { bottom: 0, height: 0, left: 0, right: width, top: 0, width, x: 0, y: 0 } as DOMRect;
    });

    const view = renderTimeline({ status: null });
    const scroll = view.container.querySelector<HTMLElement>(
      '.frog-timeline__scroll',
    ) as HTMLElement;

    expect(scroll.style.getPropertyValue('--frog-timeline-top')).toBe('100px');

    top = 160;

    view.rerender(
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
        status={<div style={{ height: 60 }}>Could not load tasks</div>}
        timeZone="UTC"
      />,
    );

    expect(scroll.style.getPropertyValue('--frog-timeline-top')).toBe('160px');
  });
});
