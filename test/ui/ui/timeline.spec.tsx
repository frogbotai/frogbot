import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { viewRecordIds } from '../../../packages/ui/src/admin/views/panel/recordSteps.js';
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
      date="2026-06-14"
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

const dayOf = (title: string) =>
  (Number(/translateX\(([-\d.]+)px\)/.exec(bar(title).style.transform)?.[1]) - 2) / DAY_WIDTH;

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
    const width = this.classList.contains('frog-timeline__track') ? DAY_WIDTH * 21 : 0;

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
    const labels = [...container.querySelectorAll('.frog-timeline__band-label')].map((label) => [
      label.querySelector('.frog-timeline__band-name')?.textContent,
      label.querySelector('.frog-timeline__band-count')?.textContent,
    ]);

    expect(labels).toEqual([
      ['Website', '2'],
      ['Mobile', '1'],
      ['Ops', '0'],
    ]);
    expect(screen.getByText('Jun 14 – Jul 4, 2026')).toBeTruthy();

    expect(dayOf('Write copy')).toBe(1);
    expect(bar('Write copy').style.width).toBe(`${4 * DAY_WIDTH - 4}px`);
    expect(bar('Design pricing').style.top).not.toBe(bar('Write copy').style.top);
    expect(dayOf('Invite testers')).toBe(10);
    expect(bar('Invite testers').style.width).toBe(`${DAY_WIDTH - 4}px`);
    expect(screen.queryByText('No dates')).toBeNull();

    const ops = container.querySelector('[data-band="ops"]') as HTMLElement;

    expect(within(ops).queryAllByRole('button')).toHaveLength(0);
    expect(container.querySelectorAll('.frog-timeline__now')).toHaveLength(1);
    expect(container.querySelector('.frog-timeline__now-pill')?.textContent).toBe('Today');
  });

  it('draws one now line across every band, at the time of day by day and mid-day by week', () => {
    const { container, unmount } = renderTimeline();
    const line = container.querySelector<HTMLElement>('.frog-timeline__now');

    expect(line?.style.left).toBe(`${(3.5 / 21) * 100}%`);
    expect(line?.style.gridRow).toBe('2 / 8');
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
        {
          ...chips[0],
          end: '2026-07-04T12:00:00.000Z',
          id: 'edge',
          start: '2026-07-04T12:00:00.000Z',
          title: 'At the edge',
        },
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
    ).toEqual(['S 14', 'S 20', 'S 21', 'S 27', 'S 28', 'S 4']);

    sunday.unmount();

    const saturday = renderTimeline({ weekStartsOn: 6 });

    expect(
      [...saturday.container.querySelectorAll('.frog-timeline__tick[data-weekend]')].map(
        (tick) => tick.textContent,
      ),
    ).toEqual(['F 19', 'S 20', 'F 26', 'S 27', 'F 3', 'S 4']);

    saturday.unmount();

    const monday = renderTimeline({ mode: 'week', weekStartsOn: 1 });
    const weeks = monday.container.querySelectorAll<HTMLElement>(
      '.frog-timeline__scale-row--top .frog-timeline__tick',
    );

    expect(weeks[0].textContent).toMatch(/^Jun 8\s–\s14, 2026$/);
    expect(weeks[1].style.left).toBe(`${(1 / 56) * 100}%`);
  });

  it('draws a two-row header: month over days, quarters over month names at quarter', () => {
    const rows = (container: HTMLElement) =>
      ['top', 'bottom'].map((row) =>
        [
          ...container.querySelectorAll(`.frog-timeline__scale-row--${row} .frog-timeline__tick`),
        ].map((tick) => tick.textContent),
      );

    const day = renderTimeline();

    expect(rows(day.container)[0]).toEqual(['June 2026', 'July 2026']);
    expect(rows(day.container)[1].slice(0, 2)).toEqual(['S 14', 'M 15']);
    expect(day.container.querySelectorAll('[data-band="web"] .frog-timeline__line')).toHaveLength(
      21,
    );

    day.unmount();

    const quarter = renderTimeline({ date: '2026-10-01', mode: 'quarter' });

    expect(rows(quarter.container)).toEqual([
      ['Q4 2026', 'Q1 2027', 'Q2 2027', 'Q3 2027'],
      ['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'],
    ]);
    expect(
      quarter.container.querySelectorAll('[data-band="web"] .frog-timeline__line[data-faint]'),
    ).toHaveLength(8);

    quarter.unmount();

    const week = renderTimeline({ mode: 'week' });
    const grid = week.container.querySelector<HTMLElement>('.frog-timeline__grid') as HTMLElement;

    expect(grid.className).toContain('frog-timeline__grid--minor');
    expect(grid.style.getPropertyValue('--frog-timeline-minor-period')).toBe('1');
    expect(week.container.querySelector('.frog-timeline__now-pill')?.parentElement?.className).toBe(
      'frog-timeline__scale',
    );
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
    expect(dayOf('Write copy')).toBe(4);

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
    expect(dayOf('Write copy')).toBe(1);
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

  it('stops a drag when the window loses focus, puts the bar back and saves nothing', async () => {
    const onMove = vi.fn();

    renderTimeline({ onMove });

    pointer(bar('Write copy'), 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + DAY_WIDTH * 2);

    expect(bar('Write copy').classList).toContain('frog-timeline__bar--dragging');
    expect(dayOf('Write copy')).toBe(3);

    fireEvent.blur(window);

    expect(bar('Write copy').classList).not.toContain('frog-timeline__bar--dragging');
    expect(dayOf('Write copy')).toBe(1);

    await act(async () => {
      pointer(window, 'pointermove', 100 + DAY_WIDTH * 3);
      pointer(window, 'pointerup', 100 + DAY_WIDTH * 3);
      await Promise.resolve();
    });

    expect(onMove).not.toHaveBeenCalled();
  });

  it('captures the pointer once a drag starts, not on the press, so a link in a bar gets its click', () => {
    renderTimeline({ onMove: vi.fn() });

    const capture = vi.fn();

    Object.defineProperty(bar('Write copy'), 'setPointerCapture', { value: capture });
    pointer(screen.getByText('Write copy'), 'pointerdown', 100);
    pointer(window, 'pointermove', 103);

    expect(capture).not.toHaveBeenCalled();

    pointer(window, 'pointermove', 110);
    pointer(window, 'pointermove', 120);

    expect(capture).toHaveBeenCalledTimes(1);

    pointer(window, 'pointerup', 120);
  });

  it('keeps dragging when a finger that pressed the title hands its capture to the bar', async () => {
    const onMove = vi.fn();

    renderTimeline({ onMove });

    await act(async () => {
      pointer(screen.getByText('Write copy'), 'pointerdown', 100);
      pointer(window, 'pointermove', 100 + DAY_WIDTH);

      fireEvent(
        bar('Write copy').querySelector('.frog-timeline__bar-content') as Element,
        new Event('lostpointercapture', { bubbles: true }),
      );

      await Promise.resolve();
      pointer(window, 'pointermove', 100 + DAY_WIDTH * 2);
      pointer(window, 'pointerup', 100 + DAY_WIDTH * 2);
      await Promise.resolve();
    });

    expect(onMove.mock.calls[0][0]).toMatchObject({ start: '2026-06-17T17:00:00.000Z' });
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

    expect(
      container.querySelectorAll('.frog-timeline__scale-row--top .frog-timeline__tick'),
    ).toHaveLength(8);

    fireEvent.click(screen.getByLabelText('Next'));

    expect(
      [...container.querySelectorAll('.frog-calendar__modes button')].map(
        (button) => button.textContent,
      ),
    ).toEqual(['Day', 'Week', 'Month']);

    fireEvent.click(screen.getByRole('button', { name: 'Month' }));

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(onNavigate.mock.calls.map(([date]) => date)).toEqual(['2026-07-12', '2026-05-20']);
    expect(onSetMode).toHaveBeenCalledWith('month', '2026-04-12');
  });

  it('shows Fit beside Today only when given onFit', () => {
    const onFit = vi.fn();
    const view = renderTimeline({ modeLabels: { fit: 'Einpassen' }, onFit });

    fireEvent.click(screen.getByRole('button', { name: 'Einpassen' }));

    expect(onFit).toHaveBeenCalledTimes(1);

    view.unmount();
    renderTimeline();

    expect(screen.queryByRole('button', { name: 'Fit to tasks' })).toBeNull();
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

  it('steps band by band, then by start, even when a sort stacks the bars', () => {
    const items: Task[] = [
      { band: 'web', end: '2026-06-19', id: 'late', start: '2026-06-18', title: 'Late web' },
      { band: 'web', end: '2026-06-16', id: 'early', start: '2026-06-15', title: 'Early web' },
      { band: 'mobile', end: '2026-06-15', id: 'mobile', start: '2026-06-14', title: 'Mobile' },
    ];

    const { container } = renderTimeline({ items, ordered: true });

    expect(viewRecordIds(container)).toEqual(['early', 'late', 'mobile']);
  });
});

describe('timeline bands and windowing', () => {
  it('folds a band to a strip of its bars, keeps its count, and unfolds from the strip', () => {
    const onToggleBand = vi.fn();
    const { container } = renderTimeline({ collapsed: ['web'], onToggleBand });
    const web = container.querySelector('[data-band="web"]') as HTMLElement;

    expect(web.style.height).toBe('32px');
    expect(within(web).queryAllByRole('button')).toHaveLength(0);
    expect(web.querySelectorAll('.frog-timeline__density')).toHaveLength(2);
    expect(screen.queryByText('Write copy')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Expand Website' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(
      container.querySelector('.frog-timeline__band-label--collapsed .frog-timeline__band-count')
        ?.textContent,
    ).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Mobile' }));
    fireEvent.click(web);

    expect(onToggleBand.mock.calls).toEqual([
      ['mobile', true],
      ['web', false],
    ]);
  });

  it('counts done records as done/total when given isDone', () => {
    const { container } = renderTimeline({ isDone: (task) => task.id === 'copy' });

    expect(container.querySelector('.frog-timeline__band-count')?.textContent).toBe('1/2');
  });

  it('draws no chevrons without onToggleBand, and no fold for an unlabeled timeline', () => {
    renderTimeline();

    expect(screen.queryByRole('button', { name: /Collapse/ })).toBeNull();
  });

  it('resizes the band column between 160 and 480px and resets on double-click', () => {
    const onBandWidth = vi.fn();
    const { container } = renderTimeline({ bandWidth: 240, onBandWidth });
    const handle = container.querySelector('.frog-timeline__band-resizer') as HTMLElement;
    const section = container.querySelector('.frog-timeline') as HTMLElement;

    expect(section.style.getPropertyValue('--frog-timeline-band-width')).toBe('240px');

    pointer(handle, 'pointerdown', 240);
    pointer(window, 'pointermove', 900);

    expect(section.style.getPropertyValue('--frog-timeline-band-width')).toBe('480px');

    pointer(window, 'pointerup', 900);
    pointer(handle, 'pointerdown', 240);
    pointer(window, 'pointermove', 20);
    pointer(window, 'pointerup', 20);
    fireEvent.doubleClick(handle);

    expect(onBandWidth.mock.calls).toEqual([[480], [160], [undefined]]);
  });

  it('saves nothing and puts the width back when a band column drag is cancelled', () => {
    const onBandWidth = vi.fn();
    const { container } = renderTimeline({ bandWidth: 240, onBandWidth });
    const handle = container.querySelector('.frog-timeline__band-resizer') as HTMLElement;
    const section = container.querySelector('.frog-timeline') as HTMLElement;

    pointer(handle, 'pointerdown', 240);
    pointer(window, 'pointermove', 400);
    pointer(window, 'pointercancel', 400);

    expect(onBandWidth).not.toHaveBeenCalled();
    expect(section.style.getPropertyValue('--frog-timeline-band-width')).toBe('240px');
  });

  it('puts the band column back on Escape, which reaches nothing else, and saves nothing', () => {
    const onBandWidth = vi.fn();
    const onKeyDown = vi.fn();
    const { container } = renderTimeline({ bandWidth: 240, onBandWidth });
    const handle = container.querySelector('.frog-timeline__band-resizer') as HTMLElement;
    const section = container.querySelector('.frog-timeline') as HTMLElement;

    document.addEventListener('keydown', onKeyDown);
    pointer(handle, 'pointerdown', 240);
    pointer(window, 'pointermove', 400);

    expect(section.style.getPropertyValue('--frog-timeline-band-width')).toBe('400px');

    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', onKeyDown);

    expect(section.style.getPropertyValue('--frog-timeline-band-width')).toBe('240px');
    expect(onKeyDown).not.toHaveBeenCalled();

    pointer(window, 'pointermove', 420);
    pointer(window, 'pointerup', 420);

    expect(section.style.getPropertyValue('--frog-timeline-band-width')).toBe('240px');
    expect(onBandWidth).not.toHaveBeenCalled();
  });

  it('renders nothing new while a drag stays inside the same day, including its first move', async () => {
    const renderBar = vi.fn((task: Task) => task.title);

    renderTimeline({ onMove: vi.fn(), renderBar });

    pointer(bar('Write copy'), 'pointerdown', 100);

    const after = renderBar.mock.calls.length;

    act(() => pointer(window, 'pointermove', 110));

    expect(bar('Write copy').classList).toContain('frog-timeline__bar--dragging');

    act(() => {
      pointer(window, 'pointermove', 115);
      pointer(window, 'pointermove', 120);
      pointer(window, 'pointermove', 124);
    });

    expect(renderBar.mock.calls.length).toBe(after);

    act(() => pointer(window, 'pointermove', 100 + DAY_WIDTH));

    expect(renderBar.mock.calls.length).toBeGreaterThan(after);

    await act(async () => {
      pointer(window, 'pointerup', 100 + DAY_WIDTH);
      await Promise.resolve();
    });

    expect(bar('Write copy').classList).not.toContain('frog-timeline__bar--dragging');
  });

  it('draws only the rows near the screen once the scroll box has a size', () => {
    const many: Task[] = Array.from({ length: 80 }, (_, index) => ({
      band: 'web',
      end: '2026-06-20T12:00:00.000Z',
      id: `t${index}`,
      start: '2026-06-15T12:00:00.000Z',
      title: `Task ${index}`,
    }));

    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('frog-timeline__scroll') ? 300 : 0;
    });

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('frog-timeline__scroll') ? 1200 : 0;
    });

    const { container } = renderTimeline({ items: many });
    const drawn = container.querySelectorAll('.frog-timeline__bar').length;

    expect(drawn).toBeGreaterThan(10);
    expect(drawn).toBeLessThan(40);
    expect(container.querySelector('.frog-timeline__band-count')?.textContent).toBe('80');
    expect((container.querySelector('[data-band="web"]') as HTMLElement).style.height).toBe(
      `${80 * 32 + 12}px`,
    );
  });
});

describe('timeline width', () => {
  const VIEW_WIDTH = '--frog-timeline-view-width';

  const renderAt = (phone: boolean) => {
    let notify = () => {};

    let width = 1200;

    vi.stubGlobal('matchMedia', (query: string) => ({
      addEventListener: () => undefined,
      matches: phone && query === '(max-width: 767px)',
      removeEventListener: () => undefined,
    }));

    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(read: () => void) {
          notify = read;
        }

        observe() {}
        disconnect() {}
      },
    );

    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run();

      return 0;
    });

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);

    const { container } = renderTimeline({ empty: 'No tasks yet', items: [] });
    const at = (selector: string) => container.querySelector(selector) as HTMLElement;

    return {
      empty: at('.frog-timeline__empty'),
      grid: at('.frog-timeline__grid'),
      resize: (next: number) =>
        act(() => {
          width = next;
          notify();
        }),
    };
  };

  afterEach(() => vi.unstubAllGlobals());

  it('writes nothing on the grid as a desktop timeline changes width, only on the empty row', () => {
    const { empty, grid, resize } = renderAt(false);

    expect(empty.style.getPropertyValue(VIEW_WIDTH)).toBe('1200px');

    const before = grid.getAttribute('style');

    resize(1100);

    expect(empty.style.getPropertyValue(VIEW_WIDTH)).toBe('1100px');
    expect(grid.getAttribute('style')).toBe(before);
    expect(grid.style.getPropertyValue(VIEW_WIDTH)).toBe('');
  });

  it('keeps the width on the grid on a phone, for the band headers', () => {
    const { grid, resize } = renderAt(true);

    expect(grid.style.getPropertyValue(VIEW_WIDTH)).toBe('1200px');

    resize(1100);

    expect(grid.style.getPropertyValue(VIEW_WIDTH)).toBe('1100px');
  });
});

describe('timeline on a phone', () => {
  it('Today centres today again after a sideways swipe on today’s range, and desktop keeps its scroll', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1344);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(356);

    const onNavigate = vi.fn();
    const scroller = () => document.querySelector('.frog-timeline__scroll') as HTMLElement;
    const phone = renderTimeline({ compact: true, date: '2026-05-20', mode: 'week', onNavigate });

    expect(scroller().scrollLeft).toBe(494);

    scroller().scrollLeft = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(onNavigate).toHaveBeenLastCalledWith('2026-05-20');
    expect(scroller().scrollLeft).toBe(494);

    phone.unmount();
    renderTimeline({ date: '2026-05-20', mode: 'week', onNavigate });

    expect(scroller().scrollLeft).toBe(0);

    scroller().scrollLeft = 120;
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(scroller().scrollLeft).toBe(120);
  });
});
