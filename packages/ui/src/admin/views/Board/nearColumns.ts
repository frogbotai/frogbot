'use client';

import { type RefObject, useEffect, useRef } from 'react';

/**
 * How long columns must stop coming on screen before they load, so a fast scroll skips those it
 * passes: TanStack Virtual's default `isScrollingResetDelay`, which a column's own cards use.
 */
export const BOARD_NEAR_DELAY = 150;

const findBoard = (view: HTMLElement | null) => view?.querySelector<HTMLElement>('.frog-board');

const findColumns = (board: HTMLElement) =>
  Array.from(board.querySelectorAll<HTMLElement>('.frog-board__column'));

/**
 * The keys of the columns on screen and the one on each side of them, TanStack Virtual's default
 * `overscan`, or `undefined` while no board is drawn.
 */
export function findNearColumns(view: HTMLElement | null): string[] | undefined {
  const board = findBoard(view);
  if (!board) return undefined;

  const box = board.getBoundingClientRect();
  const columns = findColumns(board).flatMap((column) => {
    const { left, right, width } = column.getBoundingClientRect();
    const key = column.dataset.columnKey ?? '';

    return width ? [{ key, shows: right > box.left && left < box.right }] : [];
  });

  return columns
    .filter((_, index) =>
      columns.slice(Math.max(0, index - 1), index + 2).some(({ shows }) => shows),
    )
    .map(({ key }) => key);
}

/**
 * Runs `onNear` after columns come on screen: scrolled to, or in view because the window
 * grew or a column beside them was hidden or folded. `drawn` changes when the board's columns do.
 */
export function useNearColumns(
  view: RefObject<HTMLElement | null>,
  onNear: () => void,
  drawn: unknown[],
) {
  const latest = useRef(onNear);

  useEffect(() => {
    latest.current = onNear;
  });

  useEffect(() => {
    const board = findBoard(view.current);
    if (!board) return undefined;

    let timer: ReturnType<typeof setTimeout> | undefined;

    const observer = new IntersectionObserver(
      () => {
        clearTimeout(timer);
        timer = setTimeout(() => latest.current(), BOARD_NEAR_DELAY);
      },
      { root: board },
    );

    findColumns(board).forEach((column) => observer.observe(column));

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, drawn);
}
