'use client';

import { useDroppable } from '@dnd-kit/core';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

import { showTooltipOnKeyboardFocus, Tooltip } from '../components/tooltip.js';
import PlusSignIcon from '../icons/icons/PlusSignIcon.js';
import type { BoardColumnInfo } from './ColumnHeader.js';
import type { BoardDropData, BoardPlacement } from './useBoard.js';

const PULSE_WINDOW = 2000;

/** A folded column: a thin strip with the count and the name, which still takes a dropped card. */
export function CollapsedColumn({
  blocked,
  column,
  count,
  onAdd,
  onExpand,
  placement,
  toggleRef,
}: {
  blocked?: string;
  column: BoardColumnInfo;
  count: number;
  onAdd?: () => void;
  onExpand: () => void;
  placement?: BoardPlacement;
  toggleRef: RefObject<HTMLButtonElement | null>;
}) {
  const { key, label } = column;
  const drop = useDroppable({ data: { indexAt: () => 0 } satisfies BoardDropData, id: key });
  const previousCount = useRef(count);
  const placedAt = useRef(0);
  const wasPlaced = useRef(false);
  const [pulse, setPulse] = useState(0);

  useLayoutEffect(() => {
    if (wasPlaced.current && !placement) placedAt.current = Date.now();
    wasPlaced.current = Boolean(placement);
  }, [placement]);

  useLayoutEffect(() => {
    const dropped = Date.now() - placedAt.current < PULSE_WINDOW;
    if (dropped && count > previousCount.current) setPulse((value) => value + 1);
    previousCount.current = count;
  }, [count]);

  return (
    <section
      aria-label={label}
      data-column-key={key}
      className={`frog-board__column frog-board__column--collapsed${placement ? ' frog-board__column--placing' : ''}${blocked ? ' frog-board__column--blocked' : ''}`}
      ref={drop.setNodeRef}
    >
      <Tooltip label={`Expand ${label}`} onFocus={showTooltipOnKeyboardFocus} side="right">
        <button
          aria-expanded={false}
          aria-label={`Expand ${label}`}
          className="frog-board__strip fb-slide-right-1"
          onClick={onExpand}
          ref={toggleRef}
          type="button"
        >
          <span
            className={`frog-board__column-count${pulse ? ' frog-board__column-count--pulse' : ''}`}
            key={pulse}
          >
            {placement ? count + 1 : count}
          </span>
          <span className="frog-board__strip-label">{label}</span>
        </button>
      </Tooltip>
      {onAdd ? (
        <Tooltip label={`Add to ${label}`} side="right">
          <button
            aria-label={`Add to ${label}`}
            className="frog-board__strip-add frog-board__header-action fb-slide-up-1"
            onClick={onAdd}
            type="button"
          >
            <PlusSignIcon aria-hidden size={16} />
          </button>
        </Tooltip>
      ) : null}
    </section>
  );
}
