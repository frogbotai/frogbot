import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDragEdges } from '../../../packages/ui/src/board/dragFeel';

const box = (left: number, right: number) => ({
  bottom: 600,
  height: 600,
  left,
  right,
  top: 0,
  width: right - left,
  x: left,
  y: 0,
  toJSON: () => ({}),
});

function setup(width: number) {
  const board = document.createElement('div');
  let scrollLeft = 0;

  Object.defineProperty(board, 'scrollLeft', {
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = value;
    },
  });

  board.getBoundingClientRect = () => box(0, width);

  board.scrollBy = ((options: ScrollToOptions) => {
    scrollLeft += options.left ?? 0;
  }) as typeof board.scrollBy;

  const column = document.createElement('section');

  column.className = 'frog-board__column';
  Object.defineProperty(column, 'offsetWidth', { value: 342 });
  board.append(column);
  document.body.append(board);
  const ref = { current: board };
  const { result } = renderHook(() => useDragEdges(ref, () => undefined));

  return { board, result, scroll: () => scrollLeft };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('useDragEdges with dnd-kit deltas that grow by the board scroll', () => {
  it('desktop: holding at the right edge keeps scrolling the board to hidden columns', () => {
    vi.useFakeTimers();
    const { result, scroll } = setup(1000);
    const start = { clientX: 500, clientY: 300 };
    const pointerX = 990;
    const move = () =>
      result.current.move(
        { activatorEvent: start as never, delta: { x: pointerX - 500 + scroll(), y: 0 } },
        false,
      );

    move();

    for (let tick = 0; tick < 125; tick += 1) {
      act(() => {
        vi.advanceTimersByTime(8);
      });

      move();
    }

    expect(scroll()).toBeGreaterThan(300);
  });

  it('phone: after one flip, moving the card back to the middle stops flipping', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const { result, scroll } = setup(390);
    const start = { clientX: 195, clientY: 300 };
    const moveTo = (x: number) =>
      result.current.move(
        { activatorEvent: start as never, delta: { x: x - 195 + scroll(), y: 0 } },
        true,
      );

    moveTo(380);

    act(() => {
      vi.advanceTimersByTime(600);
    });

    const afterFirstFlip = scroll();

    expect(afterFirstFlip).toBeGreaterThan(0);

    moveTo(195);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(scroll()).toBe(afterFirstFlip);

    result.current.stop();
  });
});
