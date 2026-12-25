'use client';

import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react';

import CheckmarkCircleIcon from '../icons/icons/CheckmarkCircleIcon.js';
import type { TimelineEdge, TimelineItem } from './core.js';
import type { useBarHoverCard } from './TimelineHoverCard.js';
import { barParts, ROW_HEIGHT, TRACK_PADDING } from './trackGeometry.js';
import type { TimelineBarLayout } from './useTimelineLayout.js';

/**
 * One record on its band's track: a button across its days with the title inside, or beside it when
 * the bar is short, and a handle at each edge that can be resized.
 */
export function TimelineBar<T extends TimelineItem>({
  bar,
  className,
  current,
  done,
  dragging,
  editable,
  hover,
  onClick,
  onOpen,
  onPress,
  order,
  renderAside,
  renderBar,
  resizable,
}: {
  bar: TimelineBarLayout<T>;
  className?: string;
  /** The record is the one open. */
  current?: boolean;
  done: boolean;
  dragging: boolean;
  editable: boolean;
  /** The hover card's handlers for this bar. */
  hover: ReturnType<ReturnType<typeof useBarHoverCard>['barProps']>;
  onClick: (event: MouseEvent) => void;
  /** Called when the focused bar gets Enter or Space. */
  onOpen: (event: KeyboardEvent) => void;
  /** The press handler that moves the bar, or drags one of its edges. */
  onPress: (kind: 'move' | TimelineEdge) => (event: PointerEvent<HTMLElement>) => void;
  /** Where the bar comes when the record panel steps through the timeline. */
  order: number;
  renderAside?: (item: T) => ReactNode;
  renderBar: (item: T) => ReactNode;
  resizable: boolean;
}) {
  const { item } = bar;
  const { classes, edges } = barParts({ bar, dragging, editable, extra: className, resizable });

  return (
    <div
      {...hover}
      aria-current={current || undefined}
      className={classes}
      data-id={item.id}
      data-label-hidden={bar.outside && bar.labelRoom === 0 ? '' : undefined}
      data-label-outside={bar.outside ? 'end' : undefined}
      data-long={bar.long ? '' : undefined}
      data-marker={bar.marker ? '' : undefined}
      data-record-id={item.id}
      data-record-order={order}
      onClick={onClick}
      onKeyDown={(keyboard) => {
        hover.onKeyDown(keyboard);
        if (keyboard.target !== keyboard.currentTarget) return;
        if (keyboard.key !== 'Enter' && keyboard.key !== ' ') return;
        keyboard.preventDefault();
        onOpen(keyboard);
      }}
      onPointerDown={onPress('move')}
      role="button"
      style={
        {
          '--frog-timeline-bar-color': item.color,
          '--frog-timeline-label-room': bar.outside ? `${bar.labelRoom}px` : undefined,
          '--frog-timeline-bar-x': bar.long ? `${bar.left}px` : undefined,
          top: TRACK_PADDING + bar.row * ROW_HEIGHT,
          transform: `translateX(${bar.left}px)`,
          width: bar.width,
        } as CSSProperties
      }
      tabIndex={0}
    >
      {bar.outside && done && bar.width >= 18 && !bar.marker ? (
        <CheckmarkCircleIcon className="frog-timeline__chip-check" size={14} />
      ) : null}
      <div className="frog-timeline__bar-content">{renderBar(item)}</div>
      {bar.aside && renderAside ? (
        <div className="frog-timeline__bar-aside">{renderAside(item)}</div>
      ) : null}
      {edges.map((edge) => (
        <span
          aria-hidden="true"
          className={`frog-timeline__resize frog-timeline__resize--${edge}`}
          data-edge={edge}
          key={edge}
          onPointerDown={onPress(edge)}
        />
      ))}
    </div>
  );
}
