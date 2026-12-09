'use client';

import { useDroppable } from '@dnd-kit/core';
import type { OptionColor } from '@frogbotai/protocol';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu.js';
import { Skeleton } from '../components/skeleton.js';
import { Tooltip } from '../components/tooltip.js';
import MoreHorizontalIcon from '../icons/icons/MoreHorizontalIcon.js';
import PlusSignIcon from '../icons/icons/PlusSignIcon.js';
import { type BoardColumnInfo, DefaultColumnHeader } from './ColumnHeader.js';
import type { BoardDropData, BoardPlacement } from './useBoard.js';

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
  color?: OptionColor;
  columnKey: string;
  count?: number;
  emptyLabel?: string;
  end?: ReactNode;
  /** A card's usual height in pixels, before it is measured. */
  estimateSize?: number;
  /** Shown in the body when `status` is `error`, such as a message and Retry. */
  error?: ReactNode;
  footer?: ReactNode;
  getId: (row: T) => string;
  hasMore?: boolean;
  /** Hidden columns the menu offers to show again. */
  hidden?: { key: string; label: string }[];
  info?: Omit<BoardColumnInfo, 'color' | 'key' | 'label'>;
  label: string;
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
  /** Drafts at the top of the column, such as the card the header's "+" opened. */
  start?: ReactNode;
  status?: BoardColumnStatus;
};

export function BoardColumn<T>({
  activeHeight,
  activeId,
  blocked,
  collapsed = false,
  color,
  columnKey,
  count,
  emptyLabel = 'No cards',
  end,
  estimateSize = 96,
  error,
  footer,
  hasMore,
  hidden = [],
  info,
  label,
  onAdd,
  onCollapsedChange,
  onCollapseEmpty,
  onHide,
  onReachEnd,
  onShow,
  placement,
  renderCard,
  renderColumnHeader,
  rows,
  getId,
  start,
  status,
}: BoardColumnProps<T>) {
  const parent = useRef<HTMLDivElement>(null);
  const total = count ?? rows.length;
  const virtualizer = useVirtualizer({
    count: collapsed ? 0 : rows.length,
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

  const drop = useDroppable({ data: { indexAt } satisfies BoardDropData, id: columnKey });
  const items = virtualizer.getVirtualItems();
  const shift = placement ? placement.height + ROW_GAP : 0;
  const sourceIndex = activeId ? rows.findIndex((row) => getId(row) === activeId) : -1;
  const sourceShift = sourceIndex < 0 ? 0 : activeHeight + ROW_GAP;
  const placeholderTop = placement
    ? (virtualizer.measurementsCache[placement.index]?.start ?? virtualizer.getTotalSize()) -
      (placement.index > sourceIndex ? sourceShift : 0)
    : 0;

  const isEmpty = rows.length === 0;
  const loading = status === 'loading' && isEmpty && count !== 0;
  const waiting = status === 'pending' || status === 'refreshing';
  const failed = status === 'error' && isEmpty;

  useEffect(() => {
    if (!collapsed && hasMore && (items.at(-1)?.index ?? -1) >= rows.length - 1) onReachEnd?.();
  }, [collapsed, hasMore, items, onReachEnd, rows.length]);

  const column: BoardColumnInfo = { ...info, color, key: columnKey, label };
  const startRef = useRef<ReactNode>(null);

  useEffect(() => {
    if (start && !startRef.current) parent.current?.scrollTo({ top: 0 });
    startRef.current = start ?? null;
  }, [start]);

  const blockedClass = blocked ? ' frog-board__column--blocked' : '';
  const addLabel = `Add to ${label}`;

  if (collapsed) {
    return (
      <section
        aria-label={label}
        className={`frog-board__column frog-board__column--collapsed${placement ? ' frog-board__column--placing' : ''}${blockedClass}`}
        ref={drop.setNodeRef}
      >
        <button
          aria-expanded={false}
          aria-label={`Expand ${label}`}
          className="frog-board__strip fb-slide-right-1"
          onClick={() => onCollapsedChange?.(false)}
          type="button"
        >
          <span className="frog-board__column-count">{total}</span>
          <span className="frog-board__strip-label">{label}</span>
        </button>
        {onAdd ? (
          <Tooltip label={addLabel} side="right">
            <button
              aria-label={addLabel}
              className="frog-board__strip-add frog-board__header-add fb-slide-up-1"
              onClick={() => {
                onCollapsedChange?.(false);
                onAdd();
              }}
              type="button"
            >
              <PlusSignIcon aria-hidden size={16} />
            </button>
          </Tooltip>
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-label={label}
      aria-busy={loading || waiting || undefined}
      className={`frog-board__column${placement ? ' frog-board__column--placing' : ''}${status === 'refreshing' ? ' frog-board__column--refreshing' : ''}${blockedClass}`}
      ref={drop.setNodeRef}
    >
      {blocked ? (
        <div className="frog-board__blocked" role="status">
          {blocked}
        </div>
      ) : null}
      <header className="frog-board__column-header">
        <div className="frog-board__column-title">
          {renderColumnHeader ? (
            renderColumnHeader(column, total)
          ) : (
            <DefaultColumnHeader column={column} count={total} />
          )}
        </div>
        {onAdd ? (
          <Tooltip label={addLabel}>
            <button
              aria-label={addLabel}
              className="frog-board__header-add fb-slide-up-1"
              onClick={onAdd}
              type="button"
            >
              <PlusSignIcon aria-hidden size={16} />
            </button>
          </Tooltip>
        ) : null}
        {onAdd || onCollapsedChange || onHide ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`${label} column options`}
              className="frog-board__column-menu fb-slide-up-1"
            >
              <MoreHorizontalIcon aria-hidden size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8}>
              {onAdd ? <DropdownMenuItem onSelect={onAdd}>Add card</DropdownMenuItem> : null}
              {onCollapsedChange ? (
                <DropdownMenuItem onSelect={() => onCollapsedChange(true)}>
                  Collapse column
                </DropdownMenuItem>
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
      </header>
      <div className="frog-board__column-scroll" ref={parent}>
        {start}
        {loading
          ? Array.from({ length: Math.min(count ?? 3, SKELETON_CARDS) }, (_, index) => (
              <SkeletonCard key={index} />
            ))
          : null}
        {failed ? <div className="frog-board__column-error">{error}</div> : null}
        {isEmpty && !placement && !loading && !failed && !waiting && !blocked ? (
          <div className="frog-board__empty">{emptyLabel}</div>
        ) : null}
        <div
          className="frog-board__column-items"
          style={{ height: virtualizer.getTotalSize() - sourceShift + shift }}
        >
          {items.map((item) => (
            <div
              className="frog-board__virtual-row"
              data-index={item.index}
              key={item.key}
              ref={virtualizer.measureElement}
              style={{
                transform: `translateY(${item.start - (item.index > sourceIndex ? sourceShift : 0) + (placement && item.index >= placement.index ? shift : 0)}px)`,
              }}
            >
              {item.index === sourceIndex ? (
                <div className="frog-board__source-spacer" style={{ height: activeHeight }} />
              ) : (
                renderCard(rows[item.index])
              )}
            </div>
          ))}
          {placement ? (
            <div
              className="frog-board__placeholder"
              style={{ height: placement.height, transform: `translateY(${placeholderTop}px)` }}
            />
          ) : null}
        </div>
        {status === 'loading-more' ? <SkeletonCard /> : null}
        {end}
      </div>
      {footer ? <footer className="frog-board__column-footer">{footer}</footer> : null}
    </section>
  );
}
