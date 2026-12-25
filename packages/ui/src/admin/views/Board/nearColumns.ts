'use client';

import { type RefObject, useEffect, useRef } from 'react';

/** How far past the board's sides, in pixels, a column loads before it shows. */
export const BOARD_NEAR_MARGIN = 300;
/** How long columns must stop coming near before they load, so a fast scroll skips those it passes. */
export const BOARD_NEAR_DELAY = 100;

const findBoard = (view: HTMLElement | null) => view?.querySelector<HTMLElement>('.frog-board');

const findColumns = (board: HTMLElement) =>
  Array.from(board.querySelectorAll<HTMLElement>('.frog-board__column'));

/** The keys of the columns on screen or just beside it, or `undefined` while no board is drawn. */
export function findNearColumns(view: HTMLElement | null): string[] | undefined {
  const board = findBoard(view);
  if (!board) return undefined;

  const box = board.getBoundingClientRect();

  return findColumns(board)
    .filter((column) => {
      const { left, right } = column.getBoundingClientRect();

      return right > box.left - BOARD_NEAR_MARGIN && left < box.right + BOARD_NEAR_MARGIN;
    })
    .map((column) => column.dataset.columnKey ?? '');
}

/**
 * Runs `onNear` after columns come near the screen: scrolled to, or in view because the window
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
      { root: board, rootMargin: `0px ${BOARD_NEAR_MARGIN}px` },
    );

    findColumns(board).forEach((column) => observer.observe(column));

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, drawn);
}
