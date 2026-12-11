'use client';

import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';

/** Props for the draggable shell every board card sits in. */
export type BoardCardShellProps = {
  children: ReactNode;
  className?: string;
  /** Whether this card's record is the one open, for screen readers (`aria-current`). */
  current?: boolean;
  disabled?: boolean;
  /** A color for the card's left edge, such as its priority's. */
  edge?: string;
  id: string;
  /** What screen readers call the card, such as "Write the pricing FAQ, To do". */
  label?: string;
  onClick?: (event?: MouseEvent) => void;
};

/**
 * A card that opens on click, Enter or Space and drags to another column. A card that can't be
 * dragged (`disabled`) keeps its pointer and opens all the same.
 */
export function BoardCard({
  children,
  className,
  current,
  disabled,
  edge,
  id,
  label,
  onClick,
}: BoardCardShellProps) {
  const draggable = useDraggable({ data: { label }, disabled, id });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) {
      return;
    }

    event.preventDefault();
    onClick?.();
  };

  return (
    <div
      {...draggable.attributes}
      {...draggable.listeners}
      aria-disabled={undefined}
      aria-current={current || undefined}
      aria-label={label}
      aria-roledescription="card"
      className={`frog-board__card${draggable.isDragging ? ' frog-board__card--dragging' : ''}${edge ? ' frog-board__card--edged' : ''}${className ? ` ${className}` : ''}`}
      data-drag-disabled={disabled || undefined}
      data-record-id={id}
      onAuxClick={onClick ? (event) => event.button === 1 && onClick(event) : undefined}
      onClick={onClick}
      onKeyDown={onClick ? onKeyDown : undefined}
      ref={draggable.setNodeRef}
      style={edge ? ({ '--frog-board-card-edge': edge } as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}
