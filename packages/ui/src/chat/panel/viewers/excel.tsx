'use client';

import { observeElementRect, useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { type KeyboardEvent, useMemo, useRef, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { columnName, type ExcelSheet } from './excel-read.js';
import {
  formatCount,
  ViewerDownload,
  ViewerLoading,
  ViewerNotice,
  ViewerTooLarge,
} from './notice.js';
import { officeMessage } from './office-zip.js';
import { useOffice } from './use-office.js';

/** Every row is one line this tall, as in the CSV viewer, so the grid can skip what's off screen. */
const ROW_HEIGHT = 28;
const OVERSCAN = 12;
const FALLBACK_HEIGHT = 600;
const WIDTH_SAMPLE = 200;
const MIN_COLUMN_CH = 6;
const MAX_COLUMN_CH = 40;

function observeRect(
  instance: Virtualizer<HTMLDivElement, Element>,
  onRect: (rect: { height: number; width: number }) => void,
) {
  return observeElementRect(instance, (rect) =>
    onRect(rect.height > 0 ? rect : { ...rect, height: FALLBACK_HEIGHT }),
  );
}

function columnWidths(rows: string[][], count: number): number[] {
  const widths = Array.from({ length: count }, () => MIN_COLUMN_CH);

  for (const row of rows.slice(0, WIDTH_SAMPLE)) {
    row.forEach((cell, index) => {
      if (index < count) {
        widths[index] = Math.max(widths[index], Math.min(cell.length, MAX_COLUMN_CH));
      }
    });
  }

  return widths.map((width) => width + 3);
}

function plural(count: number, one: string, many: string) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** The sheet's size under the toolbar, as `10,000 of 24,500 rows · 200 of 220 columns`. */
export function sheetStatus(sheet: ExcelSheet, width: number): string {
  const shown = sheet.rows.length;
  const rows =
    sheet.totalRows > shown
      ? `${formatCount(shown)} of ${plural(sheet.totalRows, 'row', 'rows')}`
      : plural(shown, 'row', 'rows');
  const columns =
    sheet.totalColumns > width
      ? `${formatCount(width)} of ${plural(sheet.totalColumns, 'column', 'columns')}`
      : plural(width, 'column', 'columns');

  return `${rows} · ${columns}`;
}

function SheetGrid({ name, sheet, width }: { name: string; sheet: ExcelSheet; width: number }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const widths = useMemo(() => columnWidths(sheet.rows, width), [sheet.rows, width]);
  const virtualizer = useVirtualizer({
    count: sheet.rows.length,
    estimateSize: () => ROW_HEIGHT,
    getScrollElement: () => scroller,
    observeElementRect: observeRect,
    overscan: OVERSCAN,
  });

  const items = virtualizer.getVirtualItems();
  const before = items[0]?.start ?? 0;
  const after = Math.max(0, virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0));
  const cells = Array.from({ length: width }, (_, index) => index);
  const tableWidth = widths.reduce((sum, value) => sum + value, 0);

  return (
    <div
      aria-label={`${name}, ${sheet.name}`}
      className="fb-file-view__table fb-file-view__sheet"
      ref={setScroller}
      role="region"
      tabIndex={0}
    >
      <table
        aria-colcount={width + 1}
        aria-rowcount={sheet.rows.length + 1}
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
            {cells.map((index) => (
              <th key={index} scope="col">
                {columnName(index + 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {before > 0 ? (
            <tr aria-hidden className="fb-file-view__spacer" style={{ height: before }}>
              <td colSpan={width + 1} />
            </tr>
          ) : null}
          {items.map((item) => {
            const row = sheet.rows[item.index] ?? [];
            const kinds = sheet.kinds[item.index] ?? '';

            return (
              <tr aria-rowindex={item.index + 2} key={item.key}>
                <th className="fb-file-view__row-number" scope="row">
                  {item.index + 1}
                </th>
                {cells.map((index) => (
                  <td
                    data-kind={kinds[index] && kinds[index] !== 's' ? kinds[index] : undefined}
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
              <td colSpan={width + 1} />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function SheetTabs({
  active,
  onPick,
  sheets,
}: {
  active: number;
  onPick: (index: number) => void;
  sheets: readonly ExcelSheet[];
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? sheets.length - 1
          : step === undefined
            ? undefined
            : (active + step + sheets.length) % sheets.length;

    if (to === undefined) return;

    event.preventDefault();
    onPick(to);
    tabs.current[to]?.focus();
  };

  return (
    <div aria-label="Sheets" className="fb-file-view__tabs" onKeyDown={onKeyDown} role="tablist">
      {sheets.map((item, index) => (
        <button
          aria-selected={index === active}
          className="fb-file-view__tab"
          key={`${index}:${item.name}`}
          onClick={() => onPick(index)}
          ref={(node) => {
            tabs.current[index] = node;
          }}
          role="tab"
          tabIndex={index === active ? 0 : -1}
          type="button"
        >
          {item.name}
        </button>
      ))}
    </div>
  );
}

/**
 * An Excel workbook as a grid: each sheet's first `caps.rows` rows and `caps.columns` columns,
 * read and cut to size in the Office worker, under A, B, C column headers with pinned row
 * numbers, drawing only the rows in view. Numbers and dates sit right, and dates read in the
 * person's locale. Sheet tabs sit under the grid, as in Excel.
 */
export default function ExcelViewer({ caps, file }: FileViewerProps) {
  const [picked, setPicked] = useState<{ blob: Blob; index: number }>();
  const limits = { columns: caps.columns ?? 200, rows: caps.rows ?? 10_000 };
  const byteLimit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > byteLimit;
  const result = useOffice({ blob: file.blob, kind: 'excel', limits, skip: tooLarge });
  const active = picked?.blob === file.blob ? picked.index : 0;

  if (tooLarge) return <ViewerTooLarge file={file} limit={byteLimit} />;

  if (result && 'error' in result) {
    return (
      <ViewerNotice action={<ViewerDownload file={file} />}>
        {officeMessage(result.error, 'Excel')}
      </ViewerNotice>
    );
  }

  if (!result || !('sheets' in result)) return <ViewerLoading label="Reading spreadsheet…" />;

  const sheet = result.sheets[active] ?? result.sheets[0];

  if (!sheet) return <ViewerNotice>This spreadsheet has no sheets.</ViewerNotice>;

  const width = Math.min(Math.max(0, ...sheet.rows.map((row) => row.length)), limits.columns);
  const cut = sheet.totalRows > sheet.rows.length || sheet.totalColumns > width;

  return (
    <div className="fb-file-view--sheet">
      <p aria-live="polite" className="fb-file-view__status" role="note">
        {sheet.rows.length > 0
          ? sheetStatus(sheet, width)
          : sheet.totalRows > 0
            ? `Nothing in the first ${formatCount(limits.rows)} rows and ${formatCount(limits.columns)} columns of ${plural(sheet.totalRows, 'row', 'rows')}.`
            : 'This sheet is empty.'}
        {cut ? (
          <span className="fb-file-view__status-hint">Download the file to see all of it.</span>
        ) : null}
      </p>
      {sheet.rows.length === 0 ? (
        <div className="fb-file-view__table" />
      ) : (
        <SheetGrid key={active} name={file.name} sheet={sheet} width={width} />
      )}
      {result.sheets.length > 1 ? (
        <SheetTabs
          active={result.sheets.indexOf(sheet)}
          onPick={(index) => setPicked({ blob: file.blob, index })}
          sheets={result.sheets}
        />
      ) : null}
    </div>
  );
}
