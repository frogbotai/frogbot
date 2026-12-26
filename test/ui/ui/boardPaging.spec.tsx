import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Board, type BoardProps } from '../../../packages/ui/src/index';

type Row = { id: string; status: string };

const HEIGHT = 400;
const PAGE = 20;
const SCROLL_REST = 200;

const columns = [{ key: 'todo', label: 'To do', value: 'todo' }];

const cards = (count: number): Row[] =>
  Array.from({ length: count }, (_, index) => ({ id: `card-${index}`, status: 'todo' }));

const layout: { mockRestore: () => void }[] = [];

function renderPaged(onReachEnd: (key: string) => void) {
  const board = (props: Partial<BoardProps<Row>>) => (
    <Board<Row>
      columns={columns}
      getId={(row) => row.id}
      groupBy={(row) => row.status}
      hasMore={{ todo: true }}
      onReachEnd={(key) => onReachEnd(key)}
      renderCard={(row) => row.id}
      rows={cards(PAGE)}
      {...props}
    />
  );

  const { container, rerender } = render(board({}));
  const scroller = container.querySelector<HTMLElement>('.frog-board__column-scroll')!;

  return {
    scrollTo: (top: number) => {
      scroller.scrollTop = top;
      fireEvent.scroll(scroller);
    },
    show: (props: Partial<BoardProps<Row>>) => rerender(board(props)),
  };
}

const rest = () => {
  act(() => {
    vi.advanceTimersByTime(SCROLL_REST);
  });
};

const END = 100_000;
const loading = { columnStatus: { todo: 'loading-more' as const } };

describe('Board onReachEnd', () => {
  beforeEach(() => {
    vi.useFakeTimers();

    layout.push(
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(HEIGHT),
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(272),
    );
  });

  afterEach(() => {
    vi.useRealTimers();

    for (const spy of layout.splice(0)) spy.mockRestore();
  });

  it('asks for a page once, however often the board redraws while it loads', () => {
    const onReachEnd = vi.fn();
    const { scrollTo, show } = renderPaged(onReachEnd);

    expect(onReachEnd).not.toHaveBeenCalled();

    scrollTo(END);

    for (let index = 0; index < 5; index += 1) show(loading);

    rest();
    scrollTo(END - 10);

    expect(onReachEnd.mock.calls).toEqual([['todo']]);

    show({ rows: cards(PAGE * 2) });
    rest();
    scrollTo(END * 2);

    expect(onReachEnd).toHaveBeenCalledTimes(2);
  });

  it('asks for the next page at once when the one that loaded is too short to fill the column', () => {
    const onReachEnd = vi.fn();
    const { show } = renderPaged(onReachEnd);

    show({ rows: cards(1) });
    show({ ...loading, rows: cards(1) });
    show({ rows: cards(2) });

    expect(onReachEnd).toHaveBeenCalledTimes(2);
  });

  it('waits for the next scroll after a page failed', () => {
    const onReachEnd = vi.fn();
    const { scrollTo, show } = renderPaged(onReachEnd);

    scrollTo(END);
    show(loading);

    for (let index = 0; index < 5; index += 1) show({});

    rest();

    expect(onReachEnd).toHaveBeenCalledTimes(1);

    scrollTo(END - 10);
    show(loading);
    scrollTo(END);
    show({});
    scrollTo(END - 10);
    rest();

    expect(onReachEnd).toHaveBeenCalledTimes(2);
  });

  it('asks once for a caller that never says a page is loading', () => {
    const onReachEnd = vi.fn();
    const { scrollTo, show } = renderPaged(onReachEnd);

    scrollTo(END);
    rest();

    for (let index = 0; index < 5; index += 1) show({});

    scrollTo(END - 10);

    expect(onReachEnd).toHaveBeenCalledTimes(1);

    rest();
    scrollTo(0);
    scrollTo(END);

    expect(onReachEnd).toHaveBeenCalledTimes(2);
  });

  it('holds a page reached during a refetch until the fresh cards are in', () => {
    const onReachEnd = vi.fn();
    const { scrollTo, show } = renderPaged(onReachEnd);

    show({ columnStatus: { todo: 'refreshing' } });
    scrollTo(END);

    expect(onReachEnd).not.toHaveBeenCalled();

    show({});

    expect(onReachEnd).toHaveBeenCalledTimes(1);
  });
});
