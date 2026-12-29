'use client';

import { type KeyboardEvent, useRef, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { columnName, type ExcelSheet } from './excel-read.js';
import {
  formatCount,
  officeMessage,
  ViewerDownloadNotice,
  ViewerLoading,
  ViewerNotice,
  ViewerTooLarge,
} from './notice.js';
import { useOffice } from './use-office.js';
import { countOf, VirtualTable } from './virtual-table.js';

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

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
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
    <div aria-label="Sheets" className="fb-file-view__tabs" role="tablist">
      {sheets.map((item, index) => (
        <button
          aria-selected={index === active}
          className="fb-file-view__tab"
          key={`${index}:${item.name}`}
          onClick={() => onPick(index)}
          onKeyDown={onKeyDown}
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
      <ViewerDownloadNotice file={file}>
        {officeMessage(result.error, 'Excel')}
      </ViewerDownloadNotice>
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
          ? `${countOf(sheet.rows.length, sheet.totalRows, 'row')} · ${countOf(width, sheet.totalColumns, 'column')}`
          : sheet.totalRows > 0
            ? `Nothing in the first ${formatCount(limits.rows)} rows and ${formatCount(limits.columns)} columns of ${countOf(sheet.totalRows, sheet.totalRows, 'row')}.`
            : 'This sheet is empty.'}
        {cut ? (
          <span className="fb-file-view__status-hint">Download the file to see all of it.</span>
        ) : null}
      </p>
      {sheet.rows.length === 0 ? (
        <div className="fb-file-view__table" />
      ) : (
        <VirtualTable
          header={Array.from({ length: width }, (_, index) => columnName(index + 1))}
          key={active}
          kinds={sheet.kinds}
          label={`${file.name}, ${sheet.name}`}
          minColumnCh={6}
          rows={sheet.rows}
        />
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
