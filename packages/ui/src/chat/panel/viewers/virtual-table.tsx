'use client';

import { observeElementRect, useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { useMemo, useState } from 'react';

import { formatCount } from './notice.js';

/** Every body row is one line this tall, so the table can skip what's off screen. */
export const ROW_HEIGHT = 28;

const OVERSCAN = 12;
const FALLBACK_HEIGHT = 600;
const WIDTH_SAMPLE = 200;
const MAX_COLUMN_CH = 40;

function observeRect(
  instance: Virtualizer<HTMLDivElement, Element>,
  onRect: (rect: { height: number; width: number }) => void,
) {
  return observeElementRect(instance, (rect) =>
    onRect(rect.height > 0 ? rect : { ...rect, height: FALLBACK_HEIGHT }),
  );
}

function columnWidths(header: string[], rows: string[][], minColumnCh: number): number[] {
  const sample = [header, ...rows.slice(0, WIDTH_SAMPLE)];

  return header.map((_, index) => {
    const longest = Math.max(...sample.map((row) => row[index]?.length ?? 0));

    return Math.max(minColumnCh, Math.min(longest, MAX_COLUMN_CH)) + 3;
  });
}

/** A table's size in one direction, as `2 columns`, or `200 of 1,000 columns` when it was cut. */
export function countOf(shown: number, total: number, noun: 'column' | 'row'): string {
  const label = `${formatCount(total)} ${noun}${total === 1 ? '' : 's'}`;

  return total > shown ? `${formatCount(shown)} of ${label}` : label;
}

export type VirtualTableProps = {
  /** One heading per column. */
  header: string[];
  /** One letter per cell in each row: `n` a number, `d` a date, `b` TRUE or FALSE, `s` text. */
  kinds?: string[];
  /** The table's name for a screen reader. */
  label: string;
  /** The narrowest a column gets, in characters. */
  minColumnCh: number;
  rows: string[][];
};

/** A table that scrolls both ways under a pinned header and row numbers, and draws only the rows in view. */
export function VirtualTable({ header, kinds, label, minColumnCh, rows }: VirtualTableProps) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const widths = useMemo(
    () => columnWidths(header, rows, minColumnCh),
    [header, minColumnCh, rows],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    estimateSize: () => ROW_HEIGHT,
    getScrollElement: () => scroller,
    observeElementRect: observeRect,
    overscan: OVERSCAN,
  });

  const items = virtualizer.getVirtualItems();
  const before = items[0]?.start ?? 0;
  const after = Math.max(0, virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0));
  const tableWidth = widths.reduce((sum, value) => sum + value, 0);

  return (
    <div
      aria-label={label}
      className="fb-file-view__table"
      ref={setScroller}
      role="region"
      tabIndex={0}
    >
      <table
        aria-colcount={header.length + 1}
        aria-rowcount={rows.length + 1}
        style={{ width: `max(100%, calc(${tableWidth}ch + 3.5rem))` }}
      >
        <colgroup>
          <col className="fb-file-view__row-number-column" />
          {widths.map((value, index) => (
            <col key={index} style={{ width: `${value}ch` }} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            <td aria-hidden className="fb-file-view__row-number" />
            {header.map((text, index) => (
              <th key={index} scope="col" title={text || undefined}>
                {text}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {before > 0 ? (
            <tr aria-hidden className="fb-file-view__spacer" style={{ height: before }}>
              <td colSpan={header.length + 1} />
            </tr>
          ) : null}
          {items.map((item) => {
            const row = rows[item.index] ?? [];
            const rowKinds = kinds?.[item.index] ?? '';

            return (
              <tr aria-rowindex={item.index + 2} key={item.key}>
                <th className="fb-file-view__row-number" scope="row">
                  {item.index + 1}
                </th>
                {header.map((_, index) => (
                  <td
                    data-kind={
                      rowKinds[index] && rowKinds[index] !== 's' ? rowKinds[index] : undefined
                    }
                    key={index}
                    title={row[index] || undefined}
                  >
                    {row[index] ?? ''}
                  </td>
                ))}
              </tr>
            );
          })}
          {after > 0 ? (
            <tr aria-hidden className="fb-file-view__spacer" style={{ height: after }}>
              <td colSpan={header.length + 1} />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
