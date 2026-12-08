import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CalendarHeader } from '../../../packages/ui/src/calendar/CalendarHeader.js';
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
  {
    band: 'web',
    end: '2026-06-19T17:00:00.000Z',
    id: 'design',
    start: '2026-06-17T17:00:00.000Z',
    title: 'Design pricing',
  },
  { band: 'mobile', end: '2026-06-24T17:00:00.000Z', id: 'invite', title: 'Invite testers' },
  { band: 'web', id: 'undated', title: 'No dates' },
];

const DAY_WIDTH = 50;

function renderTimeline(props: Partial<TimelineProps<Task>> = {}) {
  return render(
    <Timeline<Task>
      bands={[
        { key: 'web', label: 'Website' },
        { key: 'mobile', label: 'Mobile' },
        { key: 'ops', label: 'Ops' },
      ]}
      date="2026-06-17"
      getBand={(task) => task.band}
      items={tasks}
      renderBar={(task) => task.title}
      mode="day"
      timeZone="UTC"
      {...props}
    />,
  );
}

const bar = (title: string) =>
  screen.getByText(title).closest<HTMLElement>('.frog-timeline__bar') as HTMLElement;

const edgeOf = (title: string, edge: 'end' | 'start') =>
  bar(title).querySelector<HTMLElement>(`[data-edge="${edge}"]`) as HTMLElement;

function pointer(target: Element | Window, type: string, clientX: number) {
  fireEvent(target, new MouseEvent(type, { bubbles: true, button: 0, clientX }));
}

function hover(target: Element, pointerType: string) {
  const event = new MouseEvent('pointerover', { bubbles: true });

  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(target, event);
}

function drag(target: Element, from: number, to: number) {
  pointer(target, 'pointerdown', from);
  pointer(window, 'pointermove', from + (to - from) / 2);
  pointer(window, 'pointermove', to);
  pointer(window, 'pointerup', to);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-17T12:00:00.000Z'), toFake: ['Date'] });

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const width = this.classList.contains('frog-timeline__track') ? DAY_WIDTH * 14 : 0;

    return { bottom: 0, height: 0, left: 0, right: width, top: 0, width, x: 0, y: 0 } as DOMRect;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('timeline UI', () => {
  it('draws one band per group with bars on their days, stacking overlaps', () => {
    const { container } = renderTimeline();
    const labels = [...container.querySelectorAll('.frog-timeline__band-label')].map(
      (label) => label.textContent,
    );

    expect(labels).toEqual(['Website', 'Mobile', 'Ops']);
    expect(screen.getByText('Jun 14 – Jun 27, 2026')).toBeTruthy();

    expect(bar('Write copy').style.left).toBe(`${(1 / 14) * 100}%`);
    expect(bar('Write copy').style.width).toBe('calc(28.5714% - 4px)');
    expect(bar('Design pricing').style.top).not.toBe(bar('Write copy').style.top);
    expect(bar('Invite testers').style.left).toBe(`${(10 / 14) * 100}%`);
    expect(bar('Invite testers').style.width).toBe('calc(7.14286% - 4px)');
    expect(screen.queryByText('No dates')).toBeNull();

    const ops = container.querySelector('[data-band="ops"]') as HTMLElement;

    expect(within(ops).queryAllByRole('button')).toHaveLength(0);
    expect(container.querySelectorAll('.frog-timeline__now')).toHaveLength(1);
    expect(container.querySelector('.frog-timeline__now-pill')?.textContent).toBe('Today');
  });

  it('draws one now line across every band, at the time of day by day and mid-day by week', () => {
    const { container, unmount } = renderTimeline();
    const line = container.querySelector<HTMLElement>('.frog-timeline__now');

    expect(line?.style.left).toBe(`${(3.5 / 14) * 100}%`);
    expect(line?.style.gridRow).toBe('2 / 5');
    expect(container.querySelectorAll('.frog-timeline__today')).toHaveLength(1);

    unmount();

    const week = renderTimeline({ mode: 'week' });

    expect(week.container.querySelector('.frog-timeline__now-pill')?.textContent).toBe('17');
    expect(week.container.querySelectorAll('.frog-timeline__now')).toHaveLength(1);
    expect(week.container.querySelector('.frog-calendar__today--away')).toBeNull();

    week.unmount();

    const away = renderTimeline({ date: '2026-09-01' });

    expect(away.container.querySelector('.frog-timeline__now')).toBeNull();
    expect(away.container.querySelector('.frog-calendar__today--away')).toBeTruthy();
  });

  it('puts a short bar’s title beside it as a chip and keeps that room free in its row', () => {
    const at = (day: number) => `2026-06-${day}T12:00:00.000Z`;
    const chips: Task[] = [15, 16, 17].map((day) => ({
      band: 'web',
      end: at(day),
      id: `chip-${day}`,
      start: at(day),
      title: `Team lunch ${day}`,
    }));

    renderTimeline({
      getLabel: (task) => task.title,
      isDone: (task) => task.id === 'chip-16',
      items: [
        ...tasks,
        ...chips,
        { ...chips[0], end: at(27), id: 'edge', start: at(27), title: 'At the edge' },
      ],
    });

    const tops = chips.map(({ title }) => bar(title).style.top);

    expect(new Set(tops).size).toBe(3);
    expect(bar('Team lunch 15').dataset.labelOutside).toBe('end');
    expect(bar('Team lunch 15').style.getPropertyValue('--frog-timeline-label-room')).toMatch(
      /^\d/,
    );
    expect(bar('Team lunch 16').querySelector('.frog-timeline__chip-check')).toBeTruthy();
    expect(bar('Team lunch 15').querySelector('.frog-timeline__chip-check')).toBeNull();
    expect(bar('At the edge').dataset.labelHidden).toBe('');
    expect(bar('Write copy').dataset.labelOutside).toBeUndefined();
    expect(bar('Write copy').dataset.long).toBe('');
  });

  it('shades the weekend from the week start: Sat and Sun, or Fri and Sat for Saturday weeks', () => {
    const vars = (grid: HTMLElement) =>
      ['a', 'b', 'c'].map((key) => grid.style.getPropertyValue(`--frog-timeline-weekend-${key}`));

    const sunday = renderTimeline();
    const grid = sunday.container.querySelector<HTMLElement>('.frog-timeline__grid') as HTMLElement;

    expect(grid.className).toContain('frog-timeline__grid--weekends');
    expect(vars(grid)).toEqual(['1', '6', '7']);
    expect(
      [...sunday.container.querySelectorAll('.frog-timeline__tick[data-weekend]')].map(
        (tick) => tick.textContent,
      ),
    ).toEqual(['Sun Jun 14', 'Sat 20', 'Sun 21', 'Sat 27']);

    sunday.unmount();

    const monday = renderTimeline({ weekStartsOn: 1 });
    const mondayGrid = monday.container.querySelector<HTMLElement>('.frog-timeline__grid');

    expect(monday.container.querySelector('.frog-timeline__tick')?.textContent).toBe('Mon Jun 15');
    expect(vars(mondayGrid as HTMLElement)).toEqual(['0', '5', '7']);

    monday.unmount();

    const saturday = renderTimeline({ weekStartsOn: 6 });

    expect(
      [...saturday.container.querySelectorAll('.frog-timeline__tick[data-weekend]')].map(
        (tick) => tick.textContent,
      ),
    ).toEqual(['Sat Jun 13', 'Fri 19', 'Sat 20', 'Fri 26']);
  });

  it('shows the hover card after 400ms of mouse hover, and Escape hides it', async () => {
    renderTimeline({ renderHover: (task) => `Card for ${task.title}` });

    hover(bar('Write copy'), 'mouse');

    expect(screen.queryByRole('tooltip')).toBeNull();
    expect((await screen.findByRole('tooltip', {}, { timeout: 1_000 })).textContent).toBe(
      'Card for Write copy',
    );
    expect(bar('Write copy').getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);

    fireEvent.keyDown(bar('Write copy'), { key: 'Escape' });

    expect(screen.queryByRole('tooltip')).toBeNull();

    hover(bar('Design pricing'), 'touch');

    await act(() => new Promise((resolve) => window.setTimeout(resolve, 500)));

    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('moves the card to each bar tabbed to, not only every other one', async () => {
    const matches = Element.prototype.matches;

    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return selector === ':focus-visible'
        ? document.activeElement === this
        : matches.call(this, selector);
    });

    renderTimeline({ renderHover: (task) => `Card for ${task.title}` });

    const seen: string[] = [];

    for (const title of ['Write copy', 'Design pricing', 'Invite testers']) {
      act(() => bar(title).focus());
      await act(() => new Promise((resolve) => window.setTimeout(resolve, 0)));
      seen.push(screen.queryByRole('tooltip')?.textContent ?? 'none');
    }

    expect(seen).toEqual([
      'Card for Write copy',
      'Card for Design pricing',
      'Card for Invite testers',
    ]);
  });

  it('points aria-describedby at a card only when one renders', async () => {
    renderTimeline();

    hover(bar('Write copy'), 'mouse');
    await act(() => new Promise((resolve) => window.setTimeout(resolve, 450)));

    expect(bar('Write copy').getAttribute('aria-describedby')).toBeNull();
  });

  it('moves a bar by whole days and saves both dates once', async () => {
    const onMove = vi.fn();
    const onOpen = vi.fn();

    renderTimeline({ onMove, onOpen });

    await act(async () => {
      drag(bar('Write copy'), 100, 100 + DAY_WIDTH * 3 + 10);
      await Promise.resolve();
    });

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.calls[0][0]).toMatchObject({
      end: '2026-06-21T17:00:00.000Z',
      start: '2026-06-18T17:00:00.000Z',
    });
    expect(bar('Write copy').style.left).toBe(`${(4 / 14) * 100}%`);

    fireEvent.click(bar('Write copy'));

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('lands a drop on a weekend day, which is shaded but never skipped', async () => {
    const onMove = vi.fn();

    renderTimeline({ onMove });

    await act(async () => {
      drag(bar('Write copy'), 100, 100 + DAY_WIDTH * 5);
      await Promise.resolve();
    });

    expect(onMove.mock.calls[0][0]).toMatchObject({ start: '2026-06-20T17:00:00.000Z' });
    expect(new Date('2026-06-20T17:00:00.000Z').getUTCDay()).toBe(6);
  });

  it('puts a bar back when its save fails', async () => {
    const onMove = vi.fn().mockRejectedValue(new Error('Denied'));

    renderTimeline({ onMove });

    await act(async () => {
      drag(bar('Write copy'), 100, 100 + DAY_WIDTH * 2);
      await Promise.resolve();
    });

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(bar('Write copy').style.left).toBe(`${(1 / 14) * 100}%`);
  });

  it('resizes from either edge and fills in a missing start', async () => {
    const onResize = vi.fn();

    renderTimeline({ onResize });

    await act(async () => {
      drag(edgeOf('Write copy', 'end'), 250, 250 + DAY_WIDTH);
      await Promise.resolve();
    });

    expect(onResize.mock.calls[0][0]).toMatchObject({
      end: '2026-06-19T17:00:00.000Z',
      start: '2026-06-15T17:00:00.000Z',
    });

    await act(async () => {
      drag(edgeOf('Invite testers', 'start'), 500, 500 - DAY_WIDTH * 2);

      await Promise.resolve();
    });

    expect(onResize.mock.calls[1][0]).toMatchObject({
      end: '2026-06-24T17:00:00.000Z',
      start: '2026-06-22T17:00:00.000Z',
    });
  });

  it('opens a bar on click or Enter, and an Escape cancels a drag', async () => {
    const onMove = vi.fn();
    const onOpen = vi.fn();

    renderTimeline({ onMove, onOpen });

    pointer(bar('Design pricing'), 'pointerdown', 200);
    pointer(window, 'pointerup', 200);
    fireEvent.click(bar('Design pricing'));
    fireEvent.keyDown(bar('Invite testers'), { key: 'Enter' });

    expect(onOpen.mock.calls.map(([task]) => (task as Task).id)).toEqual(['design', 'invite']);

    await act(async () => {
      pointer(bar('Design pricing'), 'pointerdown', 200);
      pointer(window, 'pointermove', 400);
      fireEvent.keyDown(window, { key: 'Escape' });
      pointer(window, 'pointerup', 400);
      await Promise.resolve();
    });

    expect(onMove).not.toHaveBeenCalled();
  });

  it('shows no handles and no drag without edit access or an end field', async () => {
    const onMove = vi.fn();
    const view = renderTimeline({ canEdit: () => false, onMove });

    expect(view.container.querySelectorAll('.frog-timeline__resize')).toHaveLength(0);

    await act(async () => {
      drag(bar('Write copy'), 100, 300);
      await Promise.resolve();
    });

    expect(onMove).not.toHaveBeenCalled();

    view.unmount();
    const resizable = renderTimeline({ canResize: false });

    expect(resizable.container.querySelectorAll('.frog-timeline__resize')).toHaveLength(0);
    expect(bar('Write copy').className).toContain('frog-timeline__bar--editable');
  });

  it('navigates and switches mode from the shared calendar header', () => {
    const onNavigate = vi.fn();
    const onSetMode = vi.fn();
    const { container } = renderTimeline({ onNavigate, onSetMode, mode: 'week' });

    expect(container.querySelectorAll('.frog-timeline__tick')).toHaveLength(8);

    fireEvent.click(screen.getByLabelText('Next'));

    expect(
      [...container.querySelectorAll('.frog-calendar__modes button')].map(
        (button) => button.textContent,
      ),
    ).toEqual(['Day', 'Week', 'Month']);

    fireEvent.click(screen.getByRole('button', { name: 'Month' }));

    expect(onNavigate.mock.calls[0][0]).toMatch(/^2026-07-15/);
    expect(onSetMode).toHaveBeenCalledWith('month');
  });

  it('draws one unlabeled band without bands and clips bars at the range', () => {
    const { container } = renderTimeline({
      bands: undefined,
      getBand: undefined,
      items: [
        {
          band: '',
          end: '2026-07-10T12:00:00.000Z',
          id: 'long',
          start: '2026-06-01T12:00:00.000Z',
          title: 'Long',
        },
      ],
    });

    expect(container.querySelector('.frog-timeline__grid--unlabeled')).toBeTruthy();
    expect(bar('Long').className).toContain('frog-timeline__bar--clipped-start');
    expect(bar('Long').className).toContain('frog-timeline__bar--clipped-end');
    expect(bar('Long').querySelectorAll('.frog-timeline__resize')).toHaveLength(0);
  });

  it('labels the mode buttons from translations, in the order given', () => {
    const { container } = renderTimeline({
      mode: 'week',
      modeLabels: { day: 'Tag', month: 'Monat', week: 'Woche' },
      modes: ['month', 'week'],
    });

    expect(
      [...container.querySelectorAll('.frog-calendar__modes button')].map((button) => [
        button.textContent,
        button.getAttribute('aria-pressed'),
      ]),
    ).toEqual([
      ['Monat', 'false'],
      ['Woche', 'true'],
    ]);
  });

  it('keeps the calendar header label unless given one', () => {
    render(<CalendarHeader date="2026-06-17" mode="month" navigate={vi.fn()} timeZone="UTC" />);

    expect(screen.getByText('June 2026')).toBeTruthy();
  });
});
