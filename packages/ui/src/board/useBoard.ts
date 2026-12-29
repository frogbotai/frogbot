'use client';

import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/core';
import type { OptionColor } from '@frogbotai/protocol';
import { useEffect, useRef, useState } from 'react';

import { useChangeHold } from '../hooks/use-change-hold.js';
import { usePendingOverrides } from '../hooks/use-pending-overrides.js';
import type { BoardColumnInfo } from './ColumnHeader.js';

export type BoardColumn = {
  color?: OptionColor;
  key: string;
  kind?: BoardColumnInfo['kind'];
  label: string;
  user?: BoardColumnInfo['user'];
  value?: unknown;
};

export type BoardMove<T> = {
  after?: T;
  before?: T;
  from: string | null;
  row: T;
  to: string | null;
};

/**
 * Where a dragged card would land: `index` in column `key`, or `-1` for anywhere in the column
 * (a sorted board, where the sort decides). `header` marks a drop on the column's header.
 */
export type BoardPlacement = { header?: boolean; height: number; index: number; key: string };

export type BoardDropData = { header?: boolean; indexAt?: (clientY: number) => number };

const HEADER_SUFFIX = ':header';

/** The droppable id of a column's header: a drop there puts the card at the top. */
export const boardHeaderId = (key: string) => `${key}${HEADER_SUFFIX}`;

export const isBoardHeaderId = (id: string) => id.endsWith(HEADER_SUFFIX);

/** The column a droppable id belongs to: the column's own, or its header's. */
export const boardColumnKey = (id: string) =>
  isBoardHeaderId(id) ? id.slice(0, -HEADER_SUFFIX.length) : id;

/** How long the pointer rests in a sorted card's own column before the "switch to Manual" hint. */
export const BOARD_SORTED_HINT_DELAY = 600;

/**
 * Where a card dragged over column `key` would land, or `null` for nowhere. A sorted board
 * (`allowReorder` false) takes the whole column (`index: -1`) and refuses its own column.
 */
export function resolveBoardPlacement({
  allowReorder,
  blocked,
  columnLength,
  header,
  height,
  index,
  key,
  sameColumn,
  sourceIndex,
}: {
  allowReorder: boolean;
  blocked: boolean;
  columnLength: number;
  header?: boolean;
  height: number;
  /** The pointer's index in the column, when the column can tell. */
  index?: number;
  key: string;
  sameColumn: boolean;
  sourceIndex: number;
}): BoardPlacement | null {
  if (!sameColumn && blocked) return null;
  if (!allowReorder) return sameColumn ? null : { height, index: -1, key };
  const at = header ? 0 : (index ?? columnLength);
  if (sameColumn && isBoardNoopDrop({ index: at, sourceIndex })) return null;

  return header ? { header, height, index: at, key } : { height, index: at, key };
}

export function resolveBoardDrop<T>({
  activeId,
  getId,
  index,
  rows,
}: {
  activeId: string;
  getId: (row: T) => string;
  index: number;
  rows: T[];
}) {
  const sourceIndex = rows.findIndex((row) => getId(row) === activeId);
  const targetRows = rows.filter((row) => getId(row) !== activeId);
  const at = Math.min(
    sourceIndex >= 0 && index > sourceIndex ? index - 1 : index,
    targetRows.length,
  );

  const order = targetRows.map(getId);
  order.splice(at, 0, activeId);

  return { after: targetRows[at], before: targetRows[at - 1], order };
}

export function isBoardNoopDrop({
  index,
  sourceIndex,
}: {
  index: number;
  sourceIndex: number;
}): boolean {
  return sourceIndex >= 0 && (index === sourceIndex || index === sourceIndex + 1);
}

export type UseBoardProps<T> = {
  /** Columns a dragged card can't go to, with the reason shown while dragging: `{ '': 'Status is required' }`. */
  blocked?: Record<string, string>;
  columns: BoardColumn[];
  getId: (row: T) => string;
  groupBy: (row: T) => string | null | undefined;
  onMove?: (move: BoardMove<T>) => Promise<void> | void;
  allowReorder?: boolean;
  rows: T[];
  uncategorizedLabel?: string;
};

function columnOf<T>(
  row: T,
  {
    getId,
    groupBy,
    groupOverrides,
  }: Pick<UseBoardProps<T>, 'getId' | 'groupBy'> & {
    groupOverrides: Record<string, string | null>;
  },
): string {
  const id = getId(row);

  return (Object.hasOwn(groupOverrides, id) ? groupOverrides[id] : groupBy(row)) ?? '';
}

export function groupBoardRows<T>({
  columns,
  getId,
  groupBy,
  groupOverrides = {},
  orderOverrides = {},
  rows,
  uncategorizedLabel = 'Uncategorized',
}: UseBoardProps<T> & {
  groupOverrides?: Record<string, string | null>;
  orderOverrides?: Record<string, string[]>;
}) {
  return [...columns, { key: '', label: uncategorizedLabel }].map((column) => {
    const order = orderOverrides[column.key];
    const rank = (row: T) => {
      const at = order?.indexOf(getId(row)) ?? -1;

      return at < 0 ? rows.length : at;
    };

    const grouped = rows.filter(
      (row) => columnOf(row, { getId, groupBy, groupOverrides }) === column.key,
    );

    return {
      ...column,
      rows: order ? [...grouped].sort((a, b) => rank(a) - rank(b)) : grouped,
    };
  });
}

/** Drops the no-value column while it has no cards on the page and no total on the server. */
export function hideEmptyNoValue<C extends { key: string; rows: unknown[] }>(
  columns: C[],
  totals?: Record<string, number>,
): C[] {
  return columns.filter(({ key, rows }) => key !== '' || rows.length > 0 || Boolean(totals?.['']));
}

export function resolveBoardTarget<T>({
  getId,
  groupBy,
  groupOverrides = {},
  overId,
  rows,
}: Pick<UseBoardProps<T>, 'getId' | 'groupBy' | 'rows'> & {
  groupOverrides?: Record<string, string | null>;
  overId: string | null;
}): string | null {
  if (overId === null) return null;
  const overRow = rows.find((candidate) => getId(candidate) === overId);

  return overRow ? columnOf(overRow, { getId, groupBy, groupOverrides }) : boardColumnKey(overId);
}

type Point = { clientX: number; clientY: number };

/** Where the pointer is now: where the drag started plus how far it moved. */
export function boardPointer({
  activatorEvent,
  delta,
}: Pick<DragMoveEvent, 'activatorEvent' | 'delta'>): { x: number; y: number } | undefined {
  const event = activatorEvent as (Partial<Point> & { touches?: Point[] }) | null;
  const start = event?.touches?.[0] ?? event;
  if (start?.clientX === undefined || start.clientY === undefined) return undefined;

  return { x: start.clientX + delta.x, y: start.clientY + delta.y };
}

/** Where the sorted-board hint goes: under the lifted card, or under the pointer when the card's rect isn't known. */
export function hintSpot(
  active: Pick<DragMoveEvent['active'], 'rect'>,
  pointer: { x: number; y: number } | undefined,
): { x: number; y: number } | undefined {
  const card = active.rect?.current?.translated;
  if (card) return { x: card.left, y: card.bottom + 8 };

  return pointer && { x: pointer.x + 14, y: pointer.y + 18 };
}

export function useBoard<T>({
  allowReorder = false,
  blocked = {},
  columns,
  getId,
  groupBy,
  onMove,
  rows,
  uncategorizedLabel = 'Uncategorized',
}: UseBoardProps<T>) {
  const [orderOverrides, setOrderOverrides] = useState<Record<string, string[]>>({});
  const [activeId, setActiveId] = useState<string | null>(null);

  useChangeHold(activeId !== null);
  const [activeHeight, setActiveHeight] = useState(0);
  const [placement, setPlacement] = useState<BoardPlacement | null>(null);
  const placementRef = useRef<BoardPlacement | null>(null);
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hintPoint = useRef<{ x: number; y: number } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const { overrides: groupOverrides, run } = usePendingOverrides<T, string | null>({
    getId,
    items: rows,
    matches: (row, group) => (groupBy(row) ?? null) === group,
  });

  const grouped = groupBoardRows({
    columns,
    getId,
    groupBy,
    groupOverrides,
    orderOverrides,
    rows,
    uncategorizedLabel,
  });

  const resolveTarget = (overId: string | null) =>
    resolveBoardTarget({ getId, groupBy, groupOverrides, overId, rows });

  const place = (next: BoardPlacement | null) => {
    placementRef.current = next;
    setPlacement(next);
  };

  const clearHint = () => {
    clearTimeout(hintTimer.current);
    hintTimer.current = undefined;
    hintPoint.current = null;
    setHint(null);
  };

  const showHintAt = (point: { x: number; y: number } | undefined) => {
    if (!point) return;
    if (hintPoint.current && !hintTimer.current) setHint(point);
    hintPoint.current = point;

    hintTimer.current ??= setTimeout(() => {
      hintTimer.current = undefined;
      setHint(hintPoint.current);
    }, BOARD_SORTED_HINT_DELAY);
  };

  useEffect(() => () => clearTimeout(hintTimer.current), []);

  useEffect(() => {
    if (flashId === null) return;
    const timer = setTimeout(() => setFlashId(null), 1200);

    return () => clearTimeout(timer);
  }, [flashId]);

  const reset = () => {
    setActiveId(null);
    setActiveHeight(0);
    place(null);
    clearHint();
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const rect = active.rect.current.initial ?? active.rect.current.translated;
    setActiveId(String(active.id));
    setActiveHeight(rect?.height ?? 140);
  };

  const onDragMove = ({ activatorEvent, active, delta, over }: DragMoveEvent) => {
    const key = over ? resolveTarget(String(over.id)) : null;
    const id = String(active.id);
    const sameColumn = key !== null && key === resolveTarget(id);
    const point = boardPointer({ activatorEvent, delta });
    if (sameColumn && !allowReorder) showHintAt(hintSpot(active, point));
    else if (hintPoint.current) clearHint();
    if (key === null) return place(null);
    const columnRows = grouped.find((candidate) => candidate.key === key)?.rows ?? [];
    const data = over?.data.current as BoardDropData | undefined;
    const rect = active.rect.current.initial ?? active.rect.current.translated;

    place(
      resolveBoardPlacement({
        allowReorder,
        blocked: blocked[key] !== undefined,
        columnLength: columnRows.length,
        header: data?.header,
        height: rect?.height ?? 140,
        index: point && data?.indexAt ? data.indexAt(point.y) : undefined,
        key,
        sameColumn,
        sourceIndex: columnRows.findIndex((row) => getId(row) === id),
      }),
    );
  };

  const onDragCancel = reset;
  const onDragEnd = async ({ active, over }: DragEndEvent) => {
    const dropped = placementRef.current;
    reset();
    if (!over) return;
    const row = rows.find((candidate) => getId(candidate) === String(active.id));
    if (!row) return;
    const from = resolveTarget(getId(row)) || null;
    const to = resolveTarget(String(over.id)) || null;
    if (from !== to && blocked[to ?? ''] !== undefined) return;
    if (from === to && (!allowReorder || !dropped)) return;
    const id = getId(row);
    const targetColumn = grouped.find(({ key }) => key === (to ?? ''));
    const targetRows = targetColumn?.rows ?? [];
    const { after, before, order } = resolveBoardDrop({
      activeId: id,
      getId,
      index: dropped?.key === (to ?? '') && dropped.index >= 0 ? dropped.index : targetRows.length,
      rows: targetRows,
    });

    setOrderOverrides((value) => ({ ...value, [to ?? '']: order }));
    const saved = await run(id, to, () => onMove?.({ after, before, from, row, to }));
    setOrderOverrides(({ [to ?? '']: _settled, ...rest }) => rest);
    if (saved && !allowReorder) setFlashId(id);
  };

  return {
    activeHeight,
    activeId,
    columns: grouped,
    flashId,
    handlers: { onDragCancel, onDragEnd, onDragMove, onDragOver: onDragMove, onDragStart },
    hint,
    placement,
  };
}
