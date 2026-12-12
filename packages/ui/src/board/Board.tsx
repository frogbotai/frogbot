'use client';

import {
  type Active,
  type Announcements,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragMoveEvent,
  DragOverlay,
  type DragStartEvent,
  type Over,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { type ReactNode, useRef, useState } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu.js';
import { useMediaQuery } from '../hooks/use-mobile.js';
import { BoardColumn, type BoardColumnInfo, type BoardColumnStatus } from './BoardColumn.js';
import { BoardColumnChips } from './BoardColumnChips.js';
import { BOARD_PHONE_QUERY, MousePointerSensor, settleDrop, useDragEdges } from './dragFeel.js';
import { boardHeaderId, hideEmptyNoValue, useBoard, type UseBoardProps } from './useBoard.js';

/** Which columns are collapsed to a strip and which are hidden, by column key. */
export type BoardColumnState = { collapsed: string[]; hidden: string[] };

export type BoardProps<T> = UseBoardProps<T> & {
  columnState?: BoardColumnState;
  /** Each column's load state; a column not listed is ready. */
  columnStatus?: Record<string, BoardColumnStatus>;
  emptyLabel?: string;
  /** A card's usual height in pixels, for the columns' virtual scrolling. */
  estimateSize?: number;
  hasMore?: Record<string, boolean>;
  /** Adds a card at the top of a column: the header's "+" and the menu's "Add card". */
  onAdd?: (key: string) => void;
  onColumnStateChange?: (state: BoardColumnState) => void;
  onReachEnd?: (key: string) => void;
  renderCard: (row: T) => ReactNode;
  renderColumnEnd?: (column: BoardColumnInfo) => ReactNode;
  /** Drafts at the top of a column, above its cards. */
  renderColumnStart?: (column: BoardColumnInfo) => ReactNode;
  /** What a column whose load failed shows in its body, such as a message and Retry. */
  renderColumnError?: (column: BoardColumnInfo) => ReactNode;
  renderColumnFooter?: (column: BoardColumnInfo) => ReactNode;
  renderColumnHeader?: (column: BoardColumnInfo, count: number) => ReactNode;
  /**
   * How the board is sorted when it isn't sorted by hand, such as "Sorted by Due date ↑". A
   * sorted column under a dragged card shows it, and so does the hint over the card's own column.
   */
  sortLabel?: string;
  totals?: Record<string, number>;
};

const HINT_WIDTH = 280;

const isHeader = (id: unknown) => String(id).endsWith(boardHeaderId(''));

const collisionDetection: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  const header = within.find(({ id }) => isHeader(id));

  if (header) return [header, ...within.filter((collision) => collision !== header)];

  return within.length ? within : rectIntersection(args);
};

const labelOf = (card: Active) => (card.data.current as { label?: string } | undefined)?.label;

const toggle = (keys: string[], key: string, on: boolean) =>
  on ? [...keys.filter((value) => value !== key), key] : keys.filter((value) => value !== key);

export function Board<T>(props: BoardProps<T>) {
  const board = useBoard(props);
  const phone = useMediaQuery(BOARD_PHONE_QUERY);
  const boardRef = useRef<HTMLDivElement>(null);
  const lastMove = useRef<DragMoveEvent | null>(null);
  const lifted = useRef<string | undefined>(undefined);
  const edges = useDragEdges(boardRef, () => {
    if (lastMove.current) board.handlers.onDragMove(lastMove.current);
  });

  const [wholeColumnDrop, setWholeColumnDrop] = useState(false);
  const sensors = useSensors(
    useSensor(MousePointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const active = props.rows.find((row) => props.getId(row) === board.activeId);
  const state = props.columnState ?? { collapsed: [], hidden: [] };
  const onChange = props.onColumnStateChange;
  const columns = hideEmptyNoValue(board.columns, props.totals);
  const hidden = columns.filter(({ key }) => state.hidden.includes(key));

  const setCollapsed = (key: string, collapsed: boolean) =>
    onChange?.({ ...state, collapsed: toggle(state.collapsed, key, collapsed) });

  const countOf = (column: (typeof columns)[number]) =>
    props.totals?.[column.key] ?? column.rows.length;

  const collapseEmpty = () =>
    onChange?.({
      ...state,
      collapsed: columns
        .filter((column) => countOf(column) === 0)
        .reduce((current, { key }) => toggle(current, key, true), state.collapsed),
    });

  const source = active === undefined ? undefined : (props.groupBy(active) ?? '');

  const setHidden = (keys: string[], on: boolean) =>
    onChange?.({
      collapsed: state.collapsed,
      hidden: keys.reduce((current, key) => toggle(current, key, on), state.hidden),
    });

  const handlers = {
    ...board.handlers,
    onDragCancel: () => {
      lastMove.current = null;
      edges.stop();
      board.handlers.onDragCancel();
    },
    onDragEnd: (event: DragEndEvent) => {
      lastMove.current = null;
      edges.stop();
      setWholeColumnDrop(board.placement?.index === -1);

      return board.handlers.onDragEnd(event);
    },
    onDragMove: (event: DragMoveEvent) => {
      lastMove.current = event;
      board.handlers.onDragMove(event);
      edges.move(event, phone);
    },
    onDragStart: (event: DragStartEvent) => {
      lifted.current = labelOf(event.active);
      setWholeColumnDrop(false);
      if (typeof TouchEvent !== 'undefined' && event.activatorEvent instanceof TouchEvent) {
        navigator.vibrate?.(10);
      }

      board.handlers.onDragStart(event);
    },
  };

  const visible = columns.filter(({ key }) => !state.hidden.includes(key));

  const cardName = (card: Active) => labelOf(card) ?? lifted.current ?? 'the card';

  const overKey = (over: Over) => {
    const id = String(over.id);

    return isHeader(id) ? id.slice(0, -boardHeaderId('').length) : id;
  };

  const columnName = (over: Over) =>
    board.columns.find(({ key }) => key === overKey(over))?.label ?? 'a column';

  const announcements: Announcements = {
    onDragCancel: ({ active: card }) => `Put ${cardName(card)} back.`,
    onDragEnd: ({ active: card, over }) => {
      if (!over) return `Put ${cardName(card)} back.`;

      const key = overKey(over);
      const refused = key === source ? undefined : props.blocked?.[key];

      return refused
        ? `${columnName(over)} can't take ${cardName(card)}: ${refused}. Put it back.`
        : `Dropped ${cardName(card)} in ${columnName(over)}.`;
    },
    onDragOver: ({ active: card, over }) =>
      over
        ? `${cardName(card)} is over ${columnName(over)}.`
        : `${cardName(card)} is over no column.`,
    onDragStart: ({ active: card }) => `Picked up ${cardName(card)}.`,
  };

  return (
    <DndContext
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'Press Enter or Space to open the card. To move it, drag it to another column with a mouse or a finger.',
        },
      }}
      autoScroll={false}
      collisionDetection={collisionDetection}
      sensors={sensors}
      {...handlers}
    >
      {phone ? (
        <BoardColumnChips
          boardRef={boardRef}
          columns={columns.map((column) => ({
            count: countOf(column),
            key: column.key,
            label: column.label,
            muted: state.hidden.includes(column.key) || state.collapsed.includes(column.key),
          }))}
          onReveal={(key) =>
            onChange?.({
              collapsed: toggle(state.collapsed, key, false),
              hidden: toggle(state.hidden, key, false),
            })
          }
        />
      ) : null}
      <div className={`frog-board${board.activeId ? ' frog-board--dragging' : ''}`} ref={boardRef}>
        {visible.map((column) => {
          const info = {
            color: column.color,
            key: column.key,
            kind: column.kind,
            label: column.label,
            user: column.user,
          };

          return (
            <BoardColumn
              blocked={
                source !== undefined && source !== column.key
                  ? props.blocked?.[column.key]
                  : undefined
              }
              collapsed={state.collapsed.includes(column.key)}
              color={column.color}
              columnKey={column.key}
              count={props.totals?.[column.key]}
              emptyLabel={props.emptyLabel}
              estimateSize={props.estimateSize}
              end={props.renderColumnEnd?.(info)}
              flashId={board.flashId}
              error={
                props.columnStatus?.[column.key] === 'error'
                  ? props.renderColumnError?.(info)
                  : undefined
              }
              footer={props.renderColumnFooter?.(info)}
              getId={props.getId}
              hasMore={props.hasMore?.[column.key]}
              hidden={hidden.map(({ key, label }) => ({ key, label }))}
              info={{ kind: column.kind, user: column.user }}
              key={column.key}
              activeHeight={board.activeHeight}
              activeId={board.activeId}
              placement={board.placement?.key === column.key ? board.placement : undefined}
              label={column.label}
              onAdd={props.onAdd ? () => props.onAdd?.(column.key) : undefined}
              onCollapseEmpty={onChange ? collapseEmpty : undefined}
              onShow={onChange ? (key) => setHidden([key], false) : undefined}
              onCollapsedChange={
                onChange ? (collapsed) => setCollapsed(column.key, collapsed) : undefined
              }
              onHide={onChange ? () => setHidden([column.key], true) : undefined}
              onReachEnd={() => props.onReachEnd?.(column.key)}
              renderCard={props.renderCard}
              renderColumnHeader={props.renderColumnHeader}
              rows={column.rows}
              sortLabel={props.sortLabel}
              start={props.renderColumnStart?.(info)}
              status={props.columnStatus?.[column.key]}
            />
          );
        })}
        {hidden.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="frog-board__hidden fb-slide-up-1">
              Hidden · {hidden.length}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {hidden.map((column) => (
                <DropdownMenuItem key={column.key} onSelect={() => setHidden([column.key], false)}>
                  Show {column.label}
                </DropdownMenuItem>
              ))}
              {hidden.length > 1 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() =>
                      setHidden(
                        hidden.map(({ key }) => key),
                        false,
                      )
                    }
                  >
                    Show all
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <DragOverlay dropAnimation={wholeColumnDrop ? null : settleDrop}>
        {active ? <div className="frog-board__overlay">{props.renderCard(active)}</div> : null}
      </DragOverlay>
      {board.hint && props.sortLabel ? (
        <div
          className="fb-tooltip frog-board__hint"
          role="status"
          style={{
            left: Math.max(12, Math.min(board.hint.x, window.innerWidth - HINT_WIDTH - 12)),
            top: board.hint.y,
          }}
        >
          {props.sortLabel}: switch Sort to Manual to reorder
        </div>
      ) : null}
    </DndContext>
  );
}
