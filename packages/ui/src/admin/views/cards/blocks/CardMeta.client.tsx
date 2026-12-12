'use client';

import { Children, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { Tooltip } from '../../../../components/tooltip.js';

const GAP = 8;
const MORE_WIDTH = 30;

type Overflow = { from: number; hidden: string[]; left: number };

function labelOf(item: HTMLElement): string {
  const labelled = [...item.querySelectorAll<HTMLElement>('[aria-label]')]
    .map((node) => node.getAttribute('aria-label'))
    .filter(Boolean);

  return labelled.length ? labelled.join(', ') : (item.textContent ?? '').trim();
}

/**
 * Which items fit on one line. Hidden items keep their width (`visibility: hidden`), so measuring
 * again gives the same answer and the row never flickers.
 */
export function fitMetaItems(
  widths: { left: number; width: number }[],
  available: number,
  more = MORE_WIDTH,
): number {
  const fits = (count: number, room: number) =>
    count === 0 || widths[count - 1].left + widths[count - 1].width <= room;

  if (fits(widths.length, available)) return widths.length;

  let count = widths.length - 1;

  while (count > 0 && !fits(count, available - more - GAP)) count -= 1;

  return count;
}

function sameOverflow(a: Overflow | undefined, b: Overflow | undefined): boolean {
  if (!a || !b) return a === b;

  return a.from === b.from && a.left === b.left && a.hidden.join('\n') === b.hidden.join('\n');
}

/**
 * The card's one-line meta row. Children are card blocks (`AssigneeAvatars`, `DueDate`,
 * `CardField`, …), drawn in order; those that don't fit fold into "+2", whose tooltip lists them.
 */
export function CardMeta({ children }: { children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState<Overflow | undefined>();
  const shown = useRef(overflow);
  const items = Children.toArray(children);

  useLayoutEffect(() => {
    const element = row.current;

    if (!element) return;

    const show = (next: Overflow | undefined) => {
      if (sameOverflow(shown.current, next)) return;

      shown.current = next;
      setOverflow(next);
    };

    const measure = () => {
      const nodes = [
        ...element.querySelectorAll<HTMLElement>(':scope > .fb-card__meta-item'),
      ].filter((node) => node.offsetWidth > 0);

      const widths = nodes.map((node) => ({ left: node.offsetLeft, width: node.offsetWidth }));
      const visible = fitMetaItems(widths, element.clientWidth);

      if (visible >= nodes.length) {
        show(undefined);

        return;
      }

      const last = widths[visible - 1];
      const next = {
        from: Number(nodes[visible].dataset.index),
        hidden: nodes.slice(visible).map(labelOf),
        left: last ? last.left + last.width + GAP : 0,
      };

      show(next);
    };

    measure();

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    for (const item of element.querySelectorAll(':scope > .fb-card__meta-item')) {
      observer.observe(item);
    }

    return () => observer.disconnect();
  });

  return (
    <div className="fb-card__meta" ref={row}>
      {items.map((child, index) => (
        <span
          className="fb-card__meta-item"
          data-index={index}
          data-overflow={overflow && index >= overflow.from ? '' : undefined}
          key={index}
        >
          {child}
        </span>
      ))}
      {overflow ? (
        <Tooltip label={overflow.hidden.join(', ')}>
          <span className="fb-card__meta-more" style={{ left: overflow.left }}>
            +{overflow.hidden.length}
          </span>
        </Tooltip>
      ) : null}
    </div>
  );
}
