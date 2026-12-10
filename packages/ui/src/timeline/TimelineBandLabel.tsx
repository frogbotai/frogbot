'use client';

import type { CSSProperties, PointerEvent, ReactNode, RefObject } from 'react';

import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import ChevronRightIcon from '../icons/icons/ChevronRightIcon.js';
import { clampBandWidth } from './bandWidth.js';

/**
 * A band's name cell: a chevron that folds it when `onToggle` is given, the name, and its count,
 * which reads done/total when `done` is given. The head stays in view while the band scrolls.
 */
export function TimelineBandLabel({
  count,
  done,
  folded,
  label,
  name,
  onToggle,
  row,
}: {
  /** Records in the band, or undefined to show none, as while loading. */
  count?: number;
  done?: number;
  folded: boolean;
  label: ReactNode;
  name: string;
  onToggle?: () => void;
  /** The first of the band's two grid rows: the label and track share both, and on a phone the label takes the first as a header. */
  row: number;
}) {
  return (
    <div
      className={`frog-timeline__band-label${folded ? ' frog-timeline__band-label--collapsed' : ''}`}
      style={{ '--frog-timeline-band-row': row } as CSSProperties}
    >
      <div className="frog-timeline__band-head">
        {onToggle ? (
          <button
            aria-expanded={!folded}
            aria-label={`${folded ? 'Expand' : 'Collapse'} ${name}`}
            className="frog-timeline__band-toggle fb-slide-right-1"
            onClick={onToggle}
            type="button"
          >
            {folded ? (
              <ChevronRightIcon aria-hidden size={16} />
            ) : (
              <ChevronDownIcon aria-hidden size={16} />
            )}
          </button>
        ) : null}
        <span className="frog-timeline__band-name">{label}</span>
        {count === undefined ? null : (
          <span className="frog-timeline__band-count">
            {done === undefined ? count : `${done}/${count}`}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * The band column's right edge: dragging it sets the column's width live through
 * `--frog-timeline-band-width` on `root`, clamped to 160–480px, and saves it on release. A cancelled drag puts
 * the width back and saves nothing; a double-click resets it.
 */
export function TimelineBandResizer({
  bands,
  onChange,
  root,
  width,
}: {
  bands: number;
  onChange: (width: number | undefined) => void;
  root: RefObject<HTMLElement | null>;
  width: number;
}) {
  const press = (pointer: PointerEvent<HTMLElement>) => {
    const section = root.current;

    if (pointer.button !== 0 || !section) return;
    pointer.preventDefault();
    const startX = pointer.clientX;
    const before = section.style.getPropertyValue('--frog-timeline-band-width');
    let next = width;

    const move = (event: globalThis.PointerEvent) => {
      next = clampBandWidth(width + event.clientX - startX);
      section.style.setProperty('--frog-timeline-band-width', `${next}px`);
    };

    const stop = (event: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);

      if (event.type === 'pointercancel') {
        section.style.setProperty('--frog-timeline-band-width', before || null);

        return;
      }

      if (next !== width) onChange(next);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  return (
    <div
      aria-hidden="true"
      className="frog-timeline__band-resizer"
      onDoubleClick={() => {
        root.current?.style.removeProperty('--frog-timeline-band-width');
        onChange(undefined);
      }}
      onPointerDown={press}
      style={{ gridRow: `1 / ${bands * 2 + 2}` }}
    />
  );
}
