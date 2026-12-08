'use client';

import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';

export function BoardCard({
  children,
  className,
  current,
  disabled,
  edge,
  id,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  /** Whether this card's record is the one open, for screen readers (`aria-current`). */
  current?: boolean;
  disabled?: boolean;
  /** A color for the card's left edge, such as its priority's. */
  edge?: string;
  id: string;
  onClick?: (event?: MouseEvent) => void;
}) {
  const draggable = useDraggable({ disabled, id });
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
      aria-current={current || undefined}
      className={`frog-board__card${draggable.isDragging ? ' frog-board__card--dragging' : ''}${edge ? ' frog-board__card--edged' : ''}${className ? ` ${className}` : ''}`}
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
