import { DndContext } from '@dnd-kit/core';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BoardColumn } from '../../../packages/ui/src/board/BoardColumn';
import { InlineAddCard } from '../../../packages/ui/src/board/InlineAddCard';
import { useBoard } from '../../../packages/ui/src/board/useBoard';
import {
  Board,
  BoardCard,
  type BoardColumnState,
  type BoardProps,
} from '../../../packages/ui/src/index';

type Row = { id: string; status?: string };

const columns = [
  { color: 'green' as const, key: 'done', kind: 'option' as const, label: 'Done', value: 'done' },
  { key: 'backlog', kind: 'option' as const, label: 'Backlog', value: 'backlog' },
];

const person = {
  key: 'ada',
  kind: 'user' as const,
  label: 'Ada Lovelace',
  user: { email: 'ada@example.com', id: 7, name: 'Ada Lovelace' },
  value: 7,
};

const renderBoard = (renderColumnHeader?: BoardProps<Row>['renderColumnHeader']) =>
  render(
    <Board<Row>
      columns={columns}
      getId={(row) => row.id}
      groupBy={(row) => row.status}
      renderCard={(row) => row.id}
      renderColumnHeader={renderColumnHeader}
      rows={[{ id: 'unsorted' }]}
    />,
  );

const getHeaders = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('.frog-board__column-header'));

describe('Board column headers', () => {
  it('draws a coloured column label as a pill with its count', () => {
    const { container } = renderBoard();

    const [done] = getHeaders(container);
    const pill = done.querySelector('.fb-option-pill.fb-option-pill--green');

    expect(pill?.textContent).toBe('Done');
    expect(done.querySelector('.frog-board__column-count')?.textContent).toBe('0');
  });

  it('draws an uncoloured option as a gray pill, a person with an avatar, and no value plainly', () => {
    const { container } = render(
      <Board<Row>
        columns={[...columns, person]}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        renderCard={(row) => row.id}
        rows={[{ id: 'unsorted' }]}
      />,
    );

    const [, backlog, ada, uncategorized] = getHeaders(container);

    expect(backlog.querySelector('.fb-option-pill--gray')?.textContent).toBe('Backlog');
    expect(ada.querySelector('.fb-user-avatar')).not.toBeNull();
    expect(ada.querySelector('.frog-board__column-label')?.textContent).toBe('Ada Lovelace');
    expect(uncategorized.querySelector('.frog-board__column-label--none')?.textContent).toBe(
      'Uncategorized',
    );
    expect(uncategorized.querySelector('.fb-option-pill')).toBeNull();
  });

  it('adds a card at the top from the header "+"', () => {
    const onAdd = vi.fn();
    const { container, getByRole } = render(
      <Board<Row>
        columnState={{ collapsed: [], hidden: ['backlog', 'ada'] }}
        columns={[...columns, person]}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        onAdd={onAdd}
        onColumnStateChange={() => undefined}
        renderCard={(row) => row.id}
        rows={[{ id: 'a', status: 'done' }]}
      />,
    );

    fireEvent.click(getByRole('button', { name: 'Add to Done' }));

    expect(onAdd).toHaveBeenCalledWith('done');
    expect(container.querySelector('.frog-board__column-header')).not.toBeNull();
  });

  it('passes the column colour to renderColumnHeader', () => {
    const renderColumnHeader = vi.fn(() => null);

    renderBoard(renderColumnHeader);

    expect(renderColumnHeader).toHaveBeenCalledWith(
      { color: 'green', key: 'done', kind: 'option', label: 'Done' },
      0,
    );
    expect(renderColumnHeader).toHaveBeenCalledWith(
      { color: undefined, key: '', label: 'Uncategorized' },
      1,
    );
  });
});

describe('Board totals, collapse, hide and empty columns', () => {
  const renderWith = (props: Partial<BoardProps<Row>>) =>
    render(
      <Board<Row>
        columns={columns}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        renderCard={(row) => row.id}
        rows={[{ id: 'a', status: 'done' }]}
        {...props}
      />,
    );

  it('shows the total, not the loaded rows, in the default and custom headers', () => {
    const renderColumnHeader = vi.fn(() => null);
    const { container } = renderWith({ totals: { done: 120 } });

    expect(getHeaders(container)[0].querySelector('.frog-board__column-count')?.textContent).toBe(
      '120',
    );

    renderWith({ renderColumnHeader, totals: { done: 120 } });

    expect(renderColumnHeader).toHaveBeenCalledWith(expect.objectContaining({ key: 'done' }), 120);
  });

  it('marks an empty column without hiding the loaded ones', () => {
    const { container } = renderWith({});
    const empty = Array.from(container.querySelectorAll('.frog-board__column')).map((column) =>
      Boolean(column.querySelector('.frog-board__empty')),
    );

    expect(empty).toEqual([false, true]);
    expect(container.querySelector('.frog-board__empty')?.textContent).toBe('');
    expect(container.textContent).not.toContain('No cards');
  });

  it("keeps an app's own empty label", () => {
    const { container } = renderWith({ emptyLabel: 'Nothing here yet' });

    expect(container.querySelector('.frog-board__empty')?.textContent).toBe('Nothing here yet');
  });

  it('draws a collapsed column as a strip that expands on click', () => {
    const onColumnStateChange = vi.fn();
    const { container, getByRole } = renderWith({
      columnState: { collapsed: ['done'], hidden: [] },
      onColumnStateChange,
      totals: { done: 7 },
    });

    const strip = getByRole('button', { name: 'Expand Done' });

    expect(container.querySelector('.frog-board__column--collapsed')?.textContent).toContain('7');

    fireEvent.click(strip);

    expect(onColumnStateChange).toHaveBeenCalledWith({ collapsed: [], hidden: [] });
  });

  it('collapses a column from its header button and hands focus to the strip and back', () => {
    const Stateful = () => {
      const [columnState, setColumnState] = useState<BoardColumnState>({
        collapsed: [],
        hidden: [],
      });

      return (
        <Board<Row>
          columnState={columnState}
          columns={columns}
          getId={(row) => row.id}
          groupBy={(row) => row.status}
          onColumnStateChange={setColumnState}
          renderCard={(row) => row.id}
          rows={[{ id: 'a', status: 'done' }]}
        />
      );
    };

    const { container, getByRole } = render(<Stateful />);
    const collapse = getByRole('button', { name: 'Collapse Done' });

    expect(collapse.closest('.frog-board__column-header')).toBeTruthy();

    act(() => collapse.focus());
    fireEvent.click(collapse);

    const strip = getByRole('button', { name: 'Expand Done' });

    expect(container.querySelector('.frog-board__column--collapsed')).toBeTruthy();
    expect(document.activeElement).toBe(strip);

    fireEvent.click(strip);

    expect(container.querySelector('.frog-board__column--collapsed')).toBeNull();
    expect(document.activeElement).toBe(getByRole('button', { name: 'Collapse Done' }));
  });

  it('leaves the collapse button out when the board has no column state to change', () => {
    const { queryByRole } = renderWith({});

    expect(queryByRole('button', { name: 'Collapse Done' })).toBeNull();
  });

  it('leaves hidden columns out and counts them in the restore control', () => {
    const { container, getByRole } = renderWith({
      columnState: { collapsed: [], hidden: ['backlog', ''] },
      onColumnStateChange: vi.fn(),
      rows: [{ id: 'a', status: 'done' }, { id: 'b' }],
    });

    expect(container.querySelectorAll('.frog-board__column')).toHaveLength(1);
    expect(getByRole('button', { name: 'Hidden · 2' })).toBeTruthy();
  });

  it('offers no column menu without onColumnStateChange', () => {
    const { container } = renderWith({});

    expect(container.querySelector('.frog-board__column-menu')).toBeNull();
  });
});

describe('InlineAddCard', () => {
  const renderCard = (value: string, extra: Partial<Parameters<typeof InlineAddCard>[0]> = {}) => {
    const props = { onCancel: vi.fn(), onChange: vi.fn(), onSubmit: vi.fn(), value, ...extra };
    const view = render(<InlineAddCard {...props} />);

    return { ...props, input: view.getByRole('textbox', { name: 'Card title' }), view };
  };

  it('focuses the title and saves on Enter, asking for the next card', () => {
    const { input, onSubmit } = renderCard('Write tests');

    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledWith(true);
  });

  it('discards on Backspace in an empty title, and marks missing pickers once a save was tried', () => {
    const empty = renderCard('');

    fireEvent.keyDown(empty.input, { key: 'Backspace' });

    expect(empty.onCancel).toHaveBeenCalledTimes(1);

    empty.view.unmount();

    const picker = {
      error: 'Choose a project',
      input: <select aria-label="Project" />,
      label: 'Project',
      path: 'project',
      set: false,
    };

    const untried = renderCard('Ship it', { pickers: [picker] });

    expect(untried.view.queryByRole('alert')).toBeNull();
    expect(untried.view.getByText('Enter to add another · Esc to cancel')).toBeTruthy();

    untried.view.unmount();

    const tried = renderCard('Ship it', { pickers: [picker], tried: true });

    expect(tried.view.getByRole('alert').textContent).toBe('Choose a project');

    fireEvent.blur(tried.input);

    expect(tried.onSubmit).not.toHaveBeenCalled();
  });

  it('removes an empty card on Enter or blur and discards text on Escape', () => {
    const empty = renderCard('');

    fireEvent.keyDown(empty.input, { key: 'Enter' });
    fireEvent.blur(empty.input);

    expect(empty.onCancel).toHaveBeenCalledTimes(2);
    expect(empty.onSubmit).not.toHaveBeenCalled();

    empty.view.unmount();
    const typed = renderCard('Draft');

    fireEvent.keyDown(typed.input, { key: 'Escape' });

    expect(typed.onCancel).toHaveBeenCalledTimes(1);
    expect(typed.onSubmit).not.toHaveBeenCalled();
  });

  it('saves typed text on blur without asking for another card', () => {
    const { input, onSubmit } = renderCard('Draft');

    fireEvent.blur(input);

    expect(onSubmit).toHaveBeenCalledWith(false);
  });

  it('shows a failed save with Open form, and retries on Enter', () => {
    const onOpenForm = vi.fn();
    const { input, onSubmit, view } = renderCard('Draft', {
      error: 'Owner is required',
      onOpenForm,
    });

    expect(view.getByRole('alert').textContent).toContain('Owner is required');

    fireEvent.click(view.getByRole('button', { name: 'Open form' }));
    fireEvent.blur(input);

    expect(onOpenForm).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledWith(true);
  });
});

describe('Board column load states', () => {
  const renderStates = (props: Partial<BoardProps<Row>>) =>
    render(
      <Board<Row>
        columns={columns}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        renderCard={(row) => row.id}
        renderColumnError={({ label }) => `${label} failed`}
        rows={[]}
        {...props}
      />,
    );

  it('draws skeleton cards while loading, never the empty spacer, sized by the total', () => {
    const { container } = renderStates({
      columnStatus: { backlog: 'loading', done: 'loading' },
      totals: { backlog: 9, done: 2 },
    });

    const [done, backlog] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(done.querySelectorAll('.frog-board__skeleton')).toHaveLength(2);
    expect(backlog.querySelectorAll('.frog-board__skeleton')).toHaveLength(4);
    expect(done.querySelector('.frog-board__empty')).toBeNull();
    expect(done.getAttribute('aria-busy')).toBe('true');
  });

  it('draws neither skeleton nor the empty spacer while a load is pending', () => {
    const { container } = renderStates({ columnStatus: { backlog: 'pending', done: 'pending' } });

    const [done] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(done.querySelector('.frog-board__skeleton')).toBeNull();
    expect(done.querySelector('.frog-board__empty')).toBeNull();
    expect(done.getAttribute('aria-busy')).toBe('true');
  });

  it('draws no skeleton for a column whose total is 0', () => {
    const { container } = renderStates({
      columnStatus: { done: 'loading' },
      totals: { done: 0 },
    });

    const [done] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(done.querySelector('.frog-board__skeleton')).toBeNull();
    expect(done.querySelector('.frog-board__empty')).not.toBeNull();
  });

  it("shows a failed column's error in its body and leaves the others alone", () => {
    const { container, getByText } = renderStates({ columnStatus: { done: 'error' } });

    const [done, backlog] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(getByText('Done failed')).toBeTruthy();
    expect(done.querySelector('.frog-board__empty')).toBeNull();
    expect(backlog.querySelector('.frog-board__empty')).not.toBeNull();
  });

  it("shows a failed column's error under the card dropped on it", () => {
    const { container } = renderStates({
      columnStatus: { done: 'error' },
      rows: [{ id: 'a', status: 'done' }],
    });

    const [done] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(
      done.querySelector('.frog-board__column-items + .frog-board__column-error'),
    ).toBeTruthy();
  });

  it.each([
    [3, 2],
    [1, 0],
  ])('of %i cards with one shown, draws %i placeholders', (total, placeholders) => {
    const { container } = renderStates({
      columnStatus: { done: 'loading' },
      rows: [{ id: 'a', status: 'done' }],
      totals: { done: total },
    });

    const [done] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(done.querySelectorAll('.frog-board__skeleton')).toHaveLength(placeholders);
  });

  it('collapses empty columns but not ones still to load, when there are no totals', async () => {
    const onColumnStateChange = vi.fn();
    const user = userEvent.setup();

    renderStates({
      columnState: { collapsed: [], hidden: [] },
      columnStatus: { backlog: 'pending' },
      onColumnStateChange,
    });

    await user.click(screen.getByRole('button', { name: 'Done column options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Collapse empty columns' }));

    const [[{ collapsed }]] = onColumnStateChange.mock.calls as [[{ collapsed: string[] }]];

    expect(collapsed).toContain('done');
    expect(collapsed).not.toContain('backlog');
  });

  it('adds one skeleton card under the cards while the next page loads', () => {
    const { container } = renderStates({
      columnStatus: { done: 'loading-more' },
      rows: [{ id: 'a', status: 'done' }],
    });

    const [done] = Array.from(container.querySelectorAll('.frog-board__column'));

    expect(done.querySelectorAll('.frog-board__skeleton')).toHaveLength(1);
  });
});

describe('BoardCard edge', () => {
  it('marks the left edge with the given color, and nothing without one', () => {
    const { container } = render(
      <DndContext>
        <BoardCard edge="var(--color-red)" id="a">
          a
        </BoardCard>
        <BoardCard id="b">b</BoardCard>
      </DndContext>,
    );

    const card = (id: string) =>
      container.querySelector<HTMLElement>(`.frog-board__card[data-record-id="${id}"]`);

    expect(card('a')?.classList.contains('frog-board__card--edged')).toBe(true);
    expect(card('a')?.style.getPropertyValue('--frog-board-card-edge')).toBe('var(--color-red)');
    expect(card('b')?.classList.contains('frog-board__card--edged')).toBe(false);
  });
});

describe('BoardCard name and drag state', () => {
  it('names the card with its title and column, and marks one that cannot be dragged', () => {
    const onClick = vi.fn();
    const { container } = render(
      <DndContext>
        <BoardCard disabled id="a" label="Write the pricing FAQ, To do" onClick={onClick}>
          a
        </BoardCard>
        <BoardCard id="b">b</BoardCard>
      </DndContext>,
    );

    const card = (id: string) =>
      container.querySelector<HTMLElement>(`.frog-board__card[data-record-id="${id}"]`)!;

    expect(card('a').getAttribute('aria-label')).toBe('Write the pricing FAQ, To do');
    expect(card('a').getAttribute('aria-roledescription')).toBe('card');
    expect(card('a').hasAttribute('data-drag-disabled')).toBe(true);
    expect(card('b').hasAttribute('data-drag-disabled')).toBe(false);
    expect(card('a').hasAttribute('aria-disabled')).toBe(false);

    fireEvent.keyDown(card('a'), { key: 'Enter' });

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('Board screen reader text', () => {
  const layout: { mockRestore: () => void }[] = [];

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();

    for (const spy of layout.splice(0)) spy.mockRestore();
  });

  it('names the card and the column while dragging, and never promises a keyboard drag', async () => {
    const live: string[] = [];

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    vi.stubGlobal(
      'PointerEvent',
      class extends MouseEvent {
        isPrimary: boolean;
        pointerId: number;
        pointerType: string;

        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init);
          this.isPrimary = init.isPrimary ?? false;
          this.pointerId = init.pointerId ?? 0;
          this.pointerType = init.pointerType ?? '';
        }
      },
    );

    const box = { bottom: 400, height: 400, left: 0, right: 272, top: 0, width: 272, x: 0, y: 0 };

    layout.push(
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400),
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(272),
      vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockReturnValue({ ...box, toJSON: () => box }),
    );

    const { container } = render(
      <Board<Row>
        columns={columns}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        renderCard={(row) => (
          <BoardCard id={row.id} label="Write the pricing FAQ, Backlog">
            {row.id}
          </BoardCard>
        )}
        rows={[{ id: 'faq', status: 'backlog' }]}
      />,
    );

    const region = container.ownerDocument.querySelector('[id^="DndLiveRegion"]')!;
    const observer = new MutationObserver(() => {
      const text = region.textContent?.trim();

      if (text) live.push(text);
    });

    observer.observe(region, { characterData: true, childList: true, subtree: true });

    const card = container.querySelector<HTMLElement>('.frog-board__card[data-record-id="faq"]')!;
    const pointer = { button: 0, isPrimary: true, pointerId: 1, pointerType: 'mouse' };

    fireEvent.pointerDown(card, { ...pointer, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(document, { ...pointer, clientX: 40, clientY: 40 });
    fireEvent.pointerMove(document, { ...pointer, clientX: 60, clientY: 60 });
    await act(() => Promise.resolve());
    fireEvent.pointerUp(document, { ...pointer, clientX: 60, clientY: 60 });
    await act(() => Promise.resolve());

    observer.disconnect();

    const instructions = container.ownerDocument.getElementById(
      card.getAttribute('aria-describedby')!,
    );

    const said = live.join(' | ');

    expect(live.length).toBeGreaterThan(0);
    expect(said).toContain('Write the pricing FAQ');
    expect(said).toContain('Dropped Write the pricing FAQ, Backlog in Done.');
    expect(said).not.toMatch(/draggable item|droppable area|:header/i);
    expect(instructions?.textContent).not.toMatch(/space bar|arrow keys/i);
    expect(instructions?.textContent).toMatch(/Enter or Space/);
  });
});

describe('useBoard blocked columns', () => {
  it('ignores a drop on a column that cannot take the card, and never saves', async () => {
    const onMove = vi.fn();
    const { result } = renderHook(() =>
      useBoard<Row>({
        blocked: { '': 'Status is required' },
        columns,
        getId: (row) => row.id,
        groupBy: (row) => row.status,
        onMove,
        rows: [{ id: 'a', status: 'done' }],
      }),
    );

    const event = (over: string) =>
      ({
        active: { id: 'a', rect: { current: { initial: null, translated: null } } },
        over: { data: { current: {} }, id: over },
      }) as never;

    await result.current.handlers.onDragEnd(event(''));

    expect(onMove).not.toHaveBeenCalled();

    await result.current.handlers.onDragEnd(event('backlog'));

    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ from: 'done', to: 'backlog' }));
  });
});

describe('sorted board drops', () => {
  const rows: Row[] = [
    { id: 'a', status: 'done' },
    { id: 'b', status: 'backlog' },
  ];

  const sorted = (onMove = vi.fn()) =>
    renderHook(() =>
      useBoard<Row>({
        columns,
        getId: (row) => row.id,
        groupBy: (row) => row.status,
        onMove,
        rows,
      }),
    );

  const moveOver = (over: string, data: Record<string, unknown> = {}) =>
    ({
      activatorEvent: { clientX: 10, clientY: 10 },
      active: { id: 'a', rect: { current: { initial: { height: 60 }, translated: null } } },
      delta: { x: 0, y: 0 },
      over: { data: { current: data }, id: over },
    }) as never;

  it('places index -1 over another column, so the whole column is the target', () => {
    const { result } = sorted();

    act(() => result.current.handlers.onDragMove(moveOver('backlog', { indexAt: () => 0 })));

    expect(result.current.placement).toEqual({ height: 60, index: -1, key: 'backlog' });
  });

  it('follows the card into a column it entered, even when the last move event named the one before', () => {
    const { result } = sorted();

    act(() => result.current.handlers.onDragMove(moveOver('backlog')));
    act(() => result.current.handlers.onDragOver(moveOver('')));

    expect(result.current.placement?.key).toBe('');
  });

  it("refuses the card's own column, shows the hint after 600 ms, and never saves the drop", async () => {
    vi.useFakeTimers();
    const onMove = vi.fn();
    const { result } = sorted(onMove);

    act(() => result.current.handlers.onDragMove(moveOver('done')));

    expect(result.current.placement).toBeNull();
    expect(result.current.hint).toBeNull();

    act(() => {
      vi.advanceTimersByTime(599);
    });

    expect(result.current.hint).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(result.current.hint).toEqual({ x: 24, y: 28 });

    act(() => result.current.handlers.onDragMove(moveOver('backlog')));

    expect(result.current.hint).toBeNull();

    await act(() => result.current.handlers.onDragEnd(moveOver('done')));

    expect(onMove).not.toHaveBeenCalled();

    vi.useRealTimers();
  });

  it('flashes the card once its move saved, and not after a failed one', async () => {
    const { result } = sorted(vi.fn().mockResolvedValue(undefined));

    await act(() => result.current.handlers.onDragEnd(moveOver('backlog')));

    expect(result.current.flashId).toBe('a');

    const failing = sorted(vi.fn().mockRejectedValue(new Error('nope')));

    await act(() => failing.result.current.handlers.onDragEnd(moveOver('backlog')));

    expect(failing.result.current.flashId).toBeNull();
  });
});

describe('board drop targets', () => {
  const column = (props: Partial<Parameters<typeof BoardColumn<Row>>[0]>) =>
    render(
      <DndContext>
        <BoardColumn<Row>
          activeHeight={0}
          activeId={null}
          column={{ key: 'review', label: 'In review' }}
          getId={(row) => row.id}
          renderCard={(row) => row.id}
          rows={[{ id: 'a' }]}
          {...props}
        />
      </DndContext>,
    );

  it('covers a sorted column with "Drop to move to" and the sort, fading its cards', () => {
    const { container } = column({
      placement: { height: 60, index: -1, key: 'review' },
      sortLabel: 'Sorted by Due date ↑',
    });

    expect(container.querySelector('.frog-board__drop-target')?.textContent).toBe(
      'Drop to move to In reviewSorted by Due date ↑',
    );
    expect(container.querySelector('.frog-board__column--sorted-target')).not.toBeNull();
    expect(container.querySelector('.frog-board__placeholder')).toBeNull();
  });

  it('marks a header drop with a line and "Move to top", over the slot at the top', () => {
    const { container, getByText } = column({
      placement: { header: true, height: 60, index: 0, key: 'review' },
    });

    expect(container.querySelector('.frog-board__column-header--over')).not.toBeNull();
    expect(getByText('Move to top')).toBeTruthy();
    expect(container.querySelector('.frog-board__placeholder')).not.toBeNull();
  });

  it('outlines an empty column only while it is a valid target, never at rest or when blocked', () => {
    const empty = (container: HTMLElement) => ({
      placeholder: container.querySelector('.frog-board__placeholder') !== null,
      spacer: container.querySelector('.frog-board__empty') !== null,
    });

    const resting = column({ rows: [] });

    expect(empty(resting.container)).toEqual({ placeholder: false, spacer: true });
    expect(resting.container.querySelector('.frog-board__empty')?.textContent).toBe('');

    resting.unmount();

    const target = column({ placement: { height: 60, index: 0, key: 'review' }, rows: [] });

    expect(empty(target.container)).toEqual({ placeholder: true, spacer: false });
    expect(
      target.container.querySelector<HTMLElement>('.frog-board__placeholder')?.style.height,
    ).toBe('60px');

    target.unmount();

    const blocked = column({ blocked: 'Status is required', rows: [] });

    expect(empty(blocked.container)).toEqual({ placeholder: false, spacer: false });
    expect(blocked.container.textContent).toContain('Status is required');
  });

  it('previews one more card on a collapsed strip a card hovers', () => {
    const { container, rerender } = column({ collapsed: true, count: 4 });

    expect(container.querySelector('.frog-board__column-count')?.textContent).toBe('4');

    rerender(
      <DndContext>
        <BoardColumn<Row>
          activeHeight={0}
          activeId={null}
          collapsed
          column={{ key: 'review', label: 'In review' }}
          count={4}
          getId={(row) => row.id}
          placement={{ height: 60, index: 0, key: 'review' }}
          renderCard={(row) => row.id}
          rows={[]}
        />
      </DndContext>,
    );

    expect(container.querySelector('.frog-board__column-count')?.textContent).toBe('5');
    expect(container.querySelector('.frog-board__column--placing')).not.toBeNull();
  });
});

describe('collapsed strip pulse', () => {
  it('pulses the count when a card lands, however long it hovered first', () => {
    vi.useFakeTimers();
    const strip = (count: number, placed: boolean) => (
      <DndContext>
        <BoardColumn<Row>
          activeHeight={0}
          activeId={null}
          collapsed
          column={{ key: 'review', label: 'In review' }}
          count={count}
          getId={(row) => row.id}
          placement={placed ? { height: 60, index: 0, key: 'review' } : undefined}
          renderCard={(row) => row.id}
          rows={[]}
        />
      </DndContext>
    );

    const { container, rerender } = render(strip(4, false));

    rerender(strip(4, true));

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    rerender(strip(5, false));

    expect(container.querySelector('.frog-board__column-count--pulse')).not.toBeNull();

    vi.useRealTimers();
  });
});

describe('phone board', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists every column as a chip, greys folded ones, and opens one on tap', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      addEventListener: vi.fn(),
      matches: media === '(max-width: 639px)',
      media,
      removeEventListener: vi.fn(),
    }));

    const onColumnStateChange = vi.fn();
    const { getByRole } = render(
      <Board<Row>
        columnState={{ collapsed: ['backlog'], hidden: [] }}
        columns={columns}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        onColumnStateChange={onColumnStateChange}
        renderCard={(row) => row.id}
        rows={[{ id: 'a', status: 'done' }]}
      />,
    );

    const strip = getByRole('toolbar', { name: 'Columns' });
    const chips = Array.from(strip.querySelectorAll('button'));

    expect(chips.map((chip) => chip.textContent)).toEqual(['Done1', 'Backlog0']);
    expect(chips[1].className).toContain('frog-board-chips__chip--muted');

    fireEvent.click(chips[1]);

    expect(onColumnStateChange).toHaveBeenCalledWith({ collapsed: [], hidden: [] });
  });

  it('opens a column that is both hidden and collapsed in one change', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      addEventListener: vi.fn(),
      matches: media === '(max-width: 639px)',
      media,
      removeEventListener: vi.fn(),
    }));

    const onColumnStateChange = vi.fn();
    const { getByRole } = render(
      <Board<Row>
        columnState={{ collapsed: ['backlog'], hidden: ['backlog'] }}
        columns={columns}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        onColumnStateChange={onColumnStateChange}
        renderCard={(row) => row.id}
        rows={[{ id: 'a', status: 'done' }]}
      />,
    );

    fireEvent.click(getByRole('toolbar', { name: 'Columns' }).querySelectorAll('button')[1]);

    expect(onColumnStateChange).toHaveBeenCalledTimes(1);
    expect(onColumnStateChange).toHaveBeenCalledWith({ collapsed: [], hidden: [] });
  });

  it('shows no chips on a wide screen', () => {
    const { queryByRole } = renderBoard();

    expect(queryByRole('toolbar', { name: 'Columns' })).toBeNull();
  });
});
