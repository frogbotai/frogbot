'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';

/** One chip: a column's name and count; `muted` for a collapsed or hidden column. */
export type BoardColumnChip = { count: number; key: string; label: string; muted?: boolean };

/** Props for the phone board's column strip. */
export type BoardColumnChipsProps = {
  boardRef: RefObject<HTMLElement | null>;
  columns: BoardColumnChip[];
  /** Expands a collapsed column or shows a hidden one, so a tap on its chip can scroll to it. */
  onReveal: (key: string) => void;
};

const findColumn = (board: HTMLElement | null, key: string) =>
  Array.from(board?.querySelectorAll<HTMLElement>('.frog-board__column') ?? []).find(
    (column) => column.dataset.columnKey === key,
  );

/**
 * A sticky strip above a phone board with one chip per column. It marks the column on screen and
 * scrolls the board to a column when its chip is tapped. Collapsed and hidden columns are greyed;
 * tapping one opens it first.
 */
export function BoardColumnChips({ boardRef, columns, onReveal }: BoardColumnChipsProps) {
  const [active, setActive] = useState<string | undefined>(columns.find((c) => !c.muted)?.key);
  const [pending, setPending] = useState<string | undefined>(undefined);
  const strip = useRef<HTMLDivElement>(null);
  const keys = columns
    .filter(({ muted }) => !muted)
    .map(({ key }) => key)
    .join('\n');

  useEffect(() => {
    const board = boardRef.current;
    if (!board || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((entry) => entry.isIntersecting);
        const best = seen.sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const key = (best?.target as HTMLElement | undefined)?.dataset.columnKey;

        if (key !== undefined) setActive(key);
      },
      { root: board, threshold: [0.6] },
    );

    for (const key of keys.split('\n')) {
      const column = findColumn(board, key);
      if (column) observer.observe(column);
    }

    return () => observer.disconnect();
  }, [boardRef, keys]);

  useEffect(() => {
    if (pending === undefined || !keys.split('\n').includes(pending)) return;

    findColumn(boardRef.current, pending)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });

    setPending(undefined);
  }, [boardRef, keys, pending]);

  useEffect(() => {
    const chip = strip.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const parent = strip.current;
    if (!chip || !parent) return;

    parent.scrollTo({
      behavior: 'smooth',
      left: chip.offsetLeft - (parent.clientWidth - chip.offsetWidth) / 2,
    });
  }, [active]);

  return (
    <div aria-label="Columns" className="frog-board-chips" ref={strip} role="toolbar">
      {columns.map((column) => (
        <button
          aria-current={column.key === active || undefined}
          className={`frog-board-chips__chip fb-slide-up-1${column.muted ? ' frog-board-chips__chip--muted' : ''}`}
          key={column.key}
          onClick={() => {
            if (column.muted) onReveal(column.key);
            setPending(column.key);
          }}
          type="button"
        >
          <span className="frog-board-chips__label">{column.label}</span>
          <span className="frog-board-chips__count">{column.count}</span>
        </button>
      ))}
    </div>
  );
}
