'use client';

import { observeElementRect, useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useState } from 'react';

import { GlowSpinner } from '../../../components/glow-spinner.js';
import { formatBytes } from '../../../lib/format-bytes.js';
import type { FileViewerProps } from '../file-viewers.js';
import { type CsvRows, parseCsv, sniffDelimiter } from './csv-parse.js';
import { formatCount, useFileText, ViewerLoading, ViewerReadFailed } from './notice.js';

const FIRST_ROWS = 100;

/** Every body row is one line this tall, so the table can skip what's off screen. */
export const CSV_ROW_HEIGHT = 28;

const OVERSCAN = 12;

const FALLBACK_HEIGHT = 600;

function observeRect(
  instance: Virtualizer<HTMLDivElement, Element>,
  onRect: (rect: { height: number; width: number }) => void,
) {
  return observeElementRect(instance, (rect) =>
    onRect(rect.height > 0 ? rect : { ...rect, height: FALLBACK_HEIGHT }),
  );
}

const WIDTH_SAMPLE = 200;
const MIN_COLUMN_CH = 4;
const MAX_COLUMN_CH = 40;

type Parse = (rows: CsvRows) => void;

type CsvParseProps = { columns: number; delimiter: string; limit: number; text: string };

function parseHere({ columns, delimiter, limit, text }: CsvParseProps, onRows: Parse) {
  onRows(parseCsv(text, delimiter, FIRST_ROWS, false, columns));
  onRows(parseCsv(text, delimiter, limit, true, columns));
}

function parseInWorker(props: CsvParseProps, onRows: Parse) {
  if (typeof Worker === 'undefined' || typeof URL.createObjectURL !== 'function') {
    parseHere(props, onRows);

    return () => undefined;
  }

  const source = `const parse = ${parseCsv.toString()};
self.onmessage = (event) => {
  const { text, delimiter, first, limit, columns } = event.data;
  self.postMessage(parse(text, delimiter, first, false, columns));
  self.postMessage(parse(text, delimiter, limit, true, columns));
};`;

  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);

  const stop = () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };

  worker.onmessage = (event: MessageEvent<CsvRows>) => {
    onRows(event.data);
    if (event.data.total !== undefined) stop();
  };

  worker.onerror = worker.onmessageerror = () => {
    stop();
    parseHere(props, onRows);
  };

  worker.postMessage({ ...props, first: FIRST_ROWS });

  return stop;
}

function wholeRows(text: string): string {
  const end = text.lastIndexOf('\n');

  return end === -1 ? text : text.slice(0, end);
}

function columnWidths(rows: string[][], count: number): number[] {
  const widths = Array.from({ length: count }, () => MIN_COLUMN_CH);

  for (const row of rows.slice(0, WIDTH_SAMPLE + 1)) {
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

function statusText(rows: CsvRows, columns: number, cutAt: number | undefined) {
  const shown = Math.max(0, rows.rows.length - 1);

  if (rows.total === undefined) return `First ${plural(shown, 'row', 'rows')} · reading the rest…`;

  const total = Math.max(0, rows.total - 1);
  const width = rows.width ?? rows.rows[0]?.length ?? 0;
  const rowPart =
    total > shown
      ? `${formatCount(shown)} of ${plural(total, 'row', 'rows')}`
      : plural(total, 'row', 'rows');

  const columnPart =
    width > columns
      ? `${formatCount(columns)} of ${plural(width, 'column', 'columns')}`
      : plural(width, 'column', 'columns');

  const cutPart = cutAt === undefined ? '' : ` · first ${formatBytes(cutAt)} read`;

  return `${rowPart} · ${columnPart}${cutPart}`;
}

function CsvTable({ name, rows, width }: { name: string; rows: string[][]; width: number }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [header = [], ...body] = rows;
  const count = Math.max(width, header.length);
  const widths = useMemo(() => columnWidths(rows, count), [rows, count]);
  const virtualizer = useVirtualizer({
    count: body.length,
    estimateSize: () => CSV_ROW_HEIGHT,
    getScrollElement: () => scroller,
    observeElementRect: observeRect,
    overscan: OVERSCAN,
  });

  const items = virtualizer.getVirtualItems();
  const before = items[0]?.start ?? 0;
  const after = Math.max(0, virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0));
  const cells = Array.from({ length: count }, (_, index) => index);
  const tableWidth = widths.reduce((sum, value) => sum + value, 0);

  return (
    <div aria-label={name} className="fb-file-view__table" ref={setScroller} role="region">
      <table
        aria-colcount={count}
        aria-rowcount={body.length + 1}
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
              <th key={index} scope="col" title={header[index]}>
                {header[index] ?? ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {before > 0 ? (
            <tr aria-hidden className="fb-file-view__spacer" style={{ height: before }}>
              <td colSpan={count + 1} />
            </tr>
          ) : null}
          {items.map((item) => {
            const row = body[item.index] ?? [];

            return (
              <tr aria-rowindex={item.index + 2} key={item.key}>
                <td aria-hidden className="fb-file-view__row-number">
                  {item.index + 1}
                </td>
                {cells.map((index) => (
                  <td key={index} title={row[index]}>
                    {row[index] ?? ''}
                  </td>
                ))}
              </tr>
            );
          })}
          {after > 0 ? (
            <tr aria-hidden className="fb-file-view__spacer" style={{ height: after }}>
              <td colSpan={count + 1} />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

/**
 * CSV and TSV as a table. It reads the first `caps.bytes`, parses in a worker (the first rows,
 * then the rest), keeps `caps.rows` rows under the header and `caps.columns` columns, and draws
 * only the rows in view. A `.csv` file's delimiter is sniffed from its first lines.
 */
export default function CsvViewer({ caps, file }: FileViewerProps) {
  const loaded = useFileText(file.blob, caps.bytes);
  const [parsed, setParsed] = useState<{ text: string; rows: CsvRows }>();
  const limit = (caps.rows ?? 10_000) + 1;
  const columns = caps.columns ?? 200;
  const text = useMemo(
    () =>
      loaded && !loaded.failed ? (loaded.cut ? wholeRows(loaded.text) : loaded.text) : undefined,
    [loaded],
  );

  const delimiter = useMemo(
    () =>
      file.mediaType === 'text/tab-separated-values'
        ? '\t'
        : text === undefined
          ? ','
          : sniffDelimiter(text),
    [file.mediaType, text],
  );

  useEffect(() => {
    if (text === undefined) return;

    return parseInWorker({ columns, delimiter, limit, text }, (rows) => setParsed({ rows, text }));
  }, [columns, delimiter, limit, text]);

  const rows = parsed && parsed.text === text ? parsed.rows : undefined;

  if (loaded?.failed) return <ViewerReadFailed />;

  if (!rows) return <ViewerLoading label="Reading rows…" />;

  return (
    <div className="fb-file-view--csv">
      <p
        aria-live="polite"
        className="fb-file-view__status"
        data-busy={rows.total === undefined ? '' : undefined}
        role="note"
      >
        {rows.total === undefined ? <GlowSpinner size={16} /> : null}
        {statusText(rows, columns, loaded?.cut ? caps.bytes : undefined)}
      </p>
      <CsvTable
        name={file.name}
        rows={rows.rows}
        width={Math.min(rows.width ?? rows.rows[0]?.length ?? 0, columns)}
      />
    </div>
  );
}
