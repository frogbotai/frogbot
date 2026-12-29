'use client';

import { useDroppable } from '@dnd-kit/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu.js';
import { Skeleton } from '../components/skeleton.js';
import { showTooltipOnKeyboardFocus, Tooltip } from '../components/tooltip.js';
import ArrowRightToLineIcon from '../icons/icons/ArrowRightToLineIcon.js';
import MoreHorizontalIcon from '../icons/icons/MoreHorizontalIcon.js';
import PlusSignIcon from '../icons/icons/PlusSignIcon.js';
import { CollapsedColumn } from './CollapsedColumn.js';
import { type BoardColumnInfo, DefaultColumnHeader } from './ColumnHeader.js';
import { type BoardDropData, boardHeaderId, type BoardPlacement } from './useBoard.js';
import { useReachEnd } from './useReachEnd.js';

export type { BoardColumnInfo } from './ColumnHeader.js';

const ROW_GAP = 8;
const SKELETON_CARDS = 4;

/**
 * A column's load state: first load before its skeleton shows, first load, the next page
 * loading, a refetch with old cards on screen, or failed. A column with no status is ready.
 */
export type BoardColumnStatus = 'error' | 'loading' | 'loading-more' | 'pending' | 'refreshing';

function SkeletonCard() {
  return (
    <div aria-hidden className="frog-board__skeleton">
      <Skeleton className="frog-board__skeleton-title" />
      <Skeleton className="frog-board__skeleton-meta" />
    </div>
  );
}

/** Props for one board column. */
export type BoardColumnProps<T> = {
  activeHeight: number;
  activeId: string | null;
  /** Adds a card at the top: the header's "+" and the menu's "Add card". */
  onAdd?: () => void;
  /** While a card is dragged, this column can't take it; the reason shows in the column. */
  blocked?: string;
  collapsed?: boolean;
  column: BoardColumnInfo;
  count?: number;
  /** Quiet text in an empty column. Without it the column keeps its drop height and shows nothing. */
  emptyLabel?: string;
  end?: ReactNode;
  /** A card to scroll into view and flash: one just dropped on a sorted board. */
  flashId?: string | null;
  /** A card's usual height in pixels, before it is measured. */
  estimateSize?: number;
  /** Shown under any cards when `status` is `error`, such as a message and Retry. */
  error?: ReactNode;
  footer?: ReactNode;
  getId: (row: T) => string;
  hasMore?: boolean;
  /** Hidden columns the menu offers to show again. */
  hidden?: { key: string; label: string }[];
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Collapses every column with no cards. */
  onCollapseEmpty?: () => void;
  onHide?: () => void;
  onShow?: (key: string) => void;
  onReachEnd?: () => void;
  placement?: BoardPlacement;
  renderCard: (row: T) => ReactNode;
  renderColumnHeader?: (column: BoardColumnInfo, count: number) => ReactNode;
  rows: T[];
  /** How the board is sorted, such as "Sorted by Due date ↑", when it isn't sorted by hand. */
  sortLabel?: string;
  /** Drafts at the top of the column, such as the card the header's "+" opened. */
  start?: ReactNode;
  status?: BoardColumnStatus;
};

/**
 * One column: its header, its cards, drawn only while in view, and room for the card being
 * dragged over it. `collapsed` folds it to a thin strip.
 */
export function BoardColumn<T>({ collapsed = false, ...props }: BoardColumnProps<T>) {
  const { blocked, column, count, onAdd, onCollapsedChange, placement, rows } = props;
  const toggleButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  const toggleCollapsed = () => {
    refocus.current = true;
    onCollapsedChange?.(!collapsed);
  };

  useLayoutEffect(() => {
    if (!refocus.current) return;

    refocus.current = false;
    toggleButton.current?.focus();
  }, [collapsed]);

  if (collapsed) {
    return (
      <CollapsedColumn
        blocked={blocked}
        column={column}
        count={count ?? rows.length}
        onAdd={
          onAdd &&
          (() => {
            onCollapsedChange?.(false);
            onAdd();
          })
        }
        onExpand={toggleCollapsed}
        placement={placement}
        toggleRef={toggleButton}
      />
    );
  }

  return (
    <OpenColumn
      {...props}
      onCollapse={onCollapsedChange && toggleCollapsed}
      toggleRef={toggleButton}
    />
  );
}

function OpenColumn<T>({
  activeHeight,
  activeId,
  blocked,
  column,
  count,
  emptyLabel,
  end,
  error,
  estimateSize = 96,
  flashId,
  footer,
  getId,
  hasMore,
  hidden = [],
  onAdd,
  onCollapse,
  onCollapseEmpty,
  onHide,
  onReachEnd,
  onShow,
  placement,
  renderCard,
  renderColumnHeader,
  rows,
  sortLabel,
  start,
  status,
  toggleRef,
}: Omit<BoardColumnProps<T>, 'collapsed' | 'onCollapsedChange'> & {
  onCollapse?: () => void;
  toggleRef: RefObject<HTMLButtonElement | null>;
}) {
  const { key, label } = column;
  const parent = useRef<HTMLDivElement>(null);
  const total = count ?? rows.length;
  const virtualizer = useVirtualizer({
    count: rows.length,
    estimateSize: () => estimateSize + ROW_GAP,
    getItemKey: (index) => getId(rows[index]),
    getScrollElement: () => parent.current,
    overscan: 3,
  });

  const indexAt = (clientY: number) => {
    const element = parent.current;
    if (!element) return rows.length;
    const offset = clientY - element.getBoundingClientRect().top + element.scrollTop;
    const item = virtualizer.getVirtualItemForOffset(offset);
    if (!item) return offset <= 0 ? 0 : rows.length;

    return offset < item.start + item.size / 2 ? item.index : item.index + 1;
  };

  const drop = useDroppable({ data: { indexAt } satisfies BoardDropData, id: key });
  const headerDrop = useDroppable({
    data: { header: true, indexAt: () => 0 } satisfies BoardDropData,
    id: boardHeaderId(key),
  });

  const items = virtualizer.getVirtualItems();
  const slot = placement && placement.index >= 0 ? placement : undefined;
  const wholeColumn = placement?.index === -1;
  const shift = slot ? slot.height + ROW_GAP : 0;
  const sourceIndex = activeId ? rows.findIndex((row) => getId(row) === activeId) : -1;
  const sourceShift = sourceIndex < 0 ? 0 : activeHeight + ROW_GAP;
  const placeholderTop = slot
    ? (virtualizer.measurementsCache[slot.index]?.start ?? virtualizer.getTotalSize()) -
      (slot.index > sourceIndex ? sourceShift : 0)
    : 0;

  const flashIndex = flashId ? rows.findIndex((row) => getId(row) === flashId) : -1;

  useEffect(() => {
    if (flashIndex >= 0) {
      virtualizer.scrollToIndex(flashIndex, { align: 'auto', behavior: 'smooth' });
    }
  }, [flashIndex, virtualizer]);

  const isEmpty = rows.length === 0;
  const loading = status === 'loading' && count !== 0;
  const waiting = status === 'pending' || status === 'refreshing';
  const failed = status === 'error';

  useReachEnd({
    atEnd: Boolean(hasMore) && (items.at(-1)?.index ?? -1) >= rows.length - 1,
    lastId: isEmpty ? '' : getId(rows[rows.length - 1]),
    onReachEnd,
    ready: status === undefined,
    scrolling: virtualizer.isScrolling,
  });

  const startRef = useRef<ReactNode>(null);

  useEffect(() => {
    if (start && !startRef.current) parent.current?.scrollTo({ top: 0 });
    startRef.current = start ?? null;
  }, [start]);

  const addLabel = `Add to ${label}`;
  const collapseLabel = `Collapse ${label}`;

  return (
    <section
      aria-label={label}
      aria-busy={loading || waiting || undefined}
      data-column-key={key}
      className={`frog-board__column${placement ? ' frog-board__column--placing' : ''}${wholeColumn ? ' frog-board__column--sorted-target' : ''}${status === 'refreshing' ? ' frog-board__column--refreshing' : ''}${blocked ? ' frog-board__column--blocked' : ''}`}
      ref={drop.setNodeRef}
    >
      {blocked ? (
        <div className="frog-board__blocked" role="status">
          {blocked}
        </div>
      ) : null}
      <header
        className={`frog-board__column-header${placement?.header && slot ? ' frog-board__column-header--over' : ''}`}
        ref={headerDrop.setNodeRef}
      >
        <div className="frog-board__column-title">
          {renderColumnHeader ? (
            renderColumnHeader(column, total)
          ) : (
            <DefaultColumnHeader column={column} count={total} />
          )}
        </div>
        {onCollapse ? (
          <Tooltip label={collapseLabel} onFocus={showTooltipOnKeyboardFocus}>
            <button
              aria-expanded
              aria-label={collapseLabel}
              className="frog-board__header-action frog-board__header-collapse fb-slide-up-1"
              onClick={onCollapse}
              ref={toggleRef}
              type="button"
            >
              <ArrowRightToLineIcon aria-hidden size={16} />
            </button>
          </Tooltip>
        ) : null}
        {onAdd ? (
          <Tooltip label={addLabel}>
            <button
              aria-label={addLabel}
              className="frog-board__header-action fb-slide-up-1"
              onClick={onAdd}
              type="button"
            >
              <PlusSignIcon aria-hidden size={16} />
            </button>
          </Tooltip>
        ) : null}
        {onAdd || onCollapse || onHide ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`${label} column options`}
              className="frog-board__column-menu fb-slide-up-1"
            >
              <MoreHorizontalIcon aria-hidden size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8}>
              {onAdd ? <DropdownMenuItem onSelect={onAdd}>Add card</DropdownMenuItem> : null}
              {onCollapse ? (
                <DropdownMenuItem onSelect={onCollapse}>Collapse column</DropdownMenuItem>
              ) : null}
              {onCollapseEmpty ? (
                <DropdownMenuItem onSelect={onCollapseEmpty}>
                  Collapse empty columns
                </DropdownMenuItem>
              ) : null}
              {onHide ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onHide}>Hide column</DropdownMenuItem>
                </>
              ) : null}
              {onShow && hidden.length ? (
                <>
                  <DropdownMenuSeparator />
                  <div className="frog-board__menu-label">Show hidden ({hidden.length})</div>
                  {hidden.map((item) => (
                    <DropdownMenuItem key={item.key} onSelect={() => onShow(item.key)}>
                      {item.label}
                    </DropdownMenuItem>
                  ))}
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {placement?.header && slot ? (
          <span aria-hidden className="frog-board__top-label">
            Move to top
          </span>
        ) : null}
      </header>
      {wholeColumn ? (
        <div className="frog-board__drop-target" role="status">
          <span className="frog-board__drop-target-title">
            Drop to move to <strong>{label}</strong>
          </span>
          {sortLabel ? <span className="frog-board__drop-target-sort">{sortLabel}</span> : null}
        </div>
      ) : null}
      <div className="frog-board__column-scroll" ref={parent}>
        {start}
        {isEmpty && !slot && !loading && !failed && !waiting && !blocked ? (
          <div className="frog-board__empty">{emptyLabel}</div>
        ) : null}
        <div
          className="frog-board__column-items"
          style={{ height: virtualizer.getTotalSize() - sourceShift + shift }}
        >
          {items.map((item) => (
            <div
              className={`frog-board__virtual-row${item.index === flashIndex ? ' frog-board__virtual-row--flash' : ''}`}
              data-index={item.index}
              key={item.key}
              ref={virtualizer.measureElement}
              style={{
                transform: `translateY(${item.start - (item.index > sourceIndex ? sourceShift : 0) + (slot && item.index >= slot.index ? shift : 0)}px)`,
              }}
            >
              {item.index === sourceIndex ? (
                <div className="frog-board__source-spacer" style={{ height: activeHeight }} />
              ) : (
                renderCard(rows[item.index])
              )}
            </div>
          ))}
          {slot ? (
            <div
              className="frog-board__placeholder"
              style={{ height: slot.height, transform: `translateY(${placeholderTop}px)` }}
            />
          ) : null}
        </div>
        {failed ? <div className="frog-board__column-error">{error}</div> : null}
        {loading
          ? Array.from(
              { length: Math.max(0, Math.min((count ?? 3) - rows.length, SKELETON_CARDS)) },
              (_, index) => <SkeletonCard key={index} />,
            )
          : null}
        {status === 'loading-more' ? <SkeletonCard /> : null}
        {end}
      </div>
      {footer ? <footer className="frog-board__column-footer">{footer}</footer> : null}
    </section>
  );
}
