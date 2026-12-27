'use client';

import './ListGrid.css';
import './PhoneRows.css';

import { useServerFunctions, useTranslation } from '@payloadcms/ui';
import {
  createContext,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { rowRecordId } from '../../panel/recordSteps.js';
import { patchPreference } from '../../preferences.js';
import { LIST_TABLE } from '../tableSlot.js';
import { useRowsChange } from '../useRowsChange.js';
import { loadColumn, measureColumn } from './fitColumn.js';
import {
  clampWidth,
  COLUMN_WIDTH,
  type ColumnWidths,
  columnWidthsCss,
  CONTROL_COLUMNS,
  fitTitleWidth,
  fitWidth,
  type GridSettings,
  headerAccessor,
  type PhoneLayout,
  rowHeightPx,
  type RowHeightValue,
  updateColumnWidths,
} from './grid.js';
import { markUntitled } from './untitledLink.js';
import { usePhoneSelect } from './usePhoneSelect.js';

const baseClass = 'fb-list-grid';

/** The grid setup the server read for the list, and the view preference it is saved in. */
export type ListGridSettings = GridSettings & {
  preferenceKey: string;
  /** The fingerprint of the view's `rowHeight`, saved with a choice so a config change resets it. */
  rowHeightBase?: string;
};

type ListGridContext = {
  getWidth: (accessor: string) => number | undefined;
  phoneLayout: PhoneLayout;
  resize: (accessor: string, width: number) => void;
  rowHeight: RowHeightValue;
  save: () => void;
  setPhoneLayout: (layout: PhoneLayout) => void;
  setRowHeight: (rowHeight: RowHeightValue) => void;
  settings: ListGridSettings;
  widths: ColumnWidths;
};

const Context = createContext<ListGridContext | null>(null);

export function useListGrid(): ListGridContext {
  const context = use(Context);

  if (!context) throw new Error('useListGrid must be used inside ListGridProvider');

  return context;
}

/**
 * Holds the list's column widths and row height. Widths change live while a column is resized
 * and are saved when the drag or key press ends; both are saved per user in the view preference.
 * A height equal to the view's starting height is saved as no choice, so the view's own
 * `rowHeight` reaches the person again.
 */
export function ListGridProvider({
  children,
  settings,
}: {
  children: ReactNode;
  settings: ListGridSettings;
}) {
  const { serverFunction } = useServerFunctions();
  const { preferenceKey, startHeight } = settings;
  const savedKey = JSON.stringify([settings.widths, settings.rowHeight, settings.phoneLayout]);
  const [widths, setWidths] = useState(settings.widths);
  const [rowHeight, setRowHeightState] = useState(settings.rowHeight);
  const [phoneLayout, setPhoneLayoutState] = useState(settings.phoneLayout);
  const latest = useRef(widths);

  useEffect(() => {
    const [saved, height, layout] = JSON.parse(savedKey) as [
      ColumnWidths,
      RowHeightValue,
      PhoneLayout,
    ];

    latest.current = saved;
    setWidths(saved);
    setRowHeightState(height);
    setPhoneLayoutState(layout);
  }, [savedKey]);

  const patch = (value: Record<string, unknown>) =>
    void patchPreference({ key: preferenceKey, patch: value, serverFunction });

  const context: ListGridContext = {
    getWidth: (accessor) => latest.current[accessor],
    resize: (accessor, width) => {
      const next = { ...latest.current, [accessor]: clampWidth(width) };

      latest.current = next;
      setWidths(next);
    },
    phoneLayout,
    rowHeight,
    save: () => patch({ widths: latest.current }),
    setPhoneLayout: (layout) => {
      setPhoneLayoutState(layout);
      patch({ phoneLayout: layout === 'table' ? 'table' : undefined });
    },
    setRowHeight: (next) => {
      const chosen = next !== startHeight;

      setRowHeightState(next);

      patch({
        rowHeight: chosen ? next : undefined,
        ...(settings.rowHeightBase
          ? { base: { rowHeight: chosen ? settings.rowHeightBase : null } }
          : {}),
      });
    },
    settings,
    widths,
  };

  return <Context value={context}>{children}</Context>;
}

function markScrollEdges(scroller: HTMLElement) {
  scroller.toggleAttribute('data-scrolled', scroller.scrollLeft !== 0);

  scroller.toggleAttribute(
    'data-scroll-end',
    Math.abs(scroller.scrollLeft) + scroller.clientWidth >= scroller.scrollWidth - 1,
  );
}

type GridMeasure = { available: number; cells: HTMLTableCellElement[]; controls: number };

function useGridMeasure(ref: RefObject<HTMLElement | null>): GridMeasure {
  const [measure, setMeasure] = useState<GridMeasure>({ available: 0, cells: [], controls: 0 });

  useEffect(() => {
    const container = ref.current;

    if (!container) return;

    const update = () => {
      const headers = Array.from(
        container.querySelectorAll<HTMLTableCellElement>(`${LIST_TABLE} thead th`),
      );

      const cells = headers.filter((cell) => !CONTROL_COLUMNS.includes(headerAccessor(cell)));
      const firstRow = headers[0]?.parentElement;
      const controls = headers
        .filter((cell) => cell.parentElement === firstRow)
        .filter((cell) => CONTROL_COLUMNS.includes(headerAccessor(cell)))
        .reduce((sum, cell) => sum + cell.offsetWidth, 0);

      const available = container.querySelector<HTMLElement>(LIST_TABLE)?.clientWidth ?? 0;

      container.querySelectorAll<HTMLElement>(LIST_TABLE).forEach(markScrollEdges);

      setMeasure((current) =>
        current.available === available &&
        current.controls === controls &&
        current.cells.length === cells.length &&
        current.cells.every((cell, i) => cell === cells[i])
          ? current
          : { available, cells, controls },
      );
    };

    const onScroll = (event: Event) => {
      if (event.target instanceof HTMLElement && event.target.matches(LIST_TABLE)) {
        markScrollEdges(event.target);
      }
    };

    update();

    const mutations = new MutationObserver((records) => {
      if (records.some((record) => !(record.target instanceof HTMLStyleElement))) update();
    });

    const resizes = new ResizeObserver(update);

    mutations.observe(container, { childList: true, subtree: true });
    resizes.observe(container);
    container.addEventListener('scroll', onScroll, true);

    return () => {
      mutations.disconnect();
      resizes.disconnect();
      container.removeEventListener('scroll', onScroll, true);
    };
  }, [ref]);

  return measure;
}

function useRowMarks(
  ref: RefObject<HTMLElement | null>,
  colors: Record<string, string> = {},
  title?: string,
) {
  const key = JSON.stringify(colors);
  const byId = useMemo(() => JSON.parse(key) as Record<string, string>, [key]);
  const titleClass = title ? `cell-${title.replace(/\./g, '__')}` : undefined;
  const untitled = useTranslation().t('general:untitled');

  useRowsChange(
    ref,
    useCallback(
      (container) =>
        container
          .querySelectorAll<HTMLTableRowElement>(`${LIST_TABLE} tbody > tr`)
          .forEach((row) => {
            const id = rowRecordId(row);
            const color = id === undefined ? undefined : byId[id];

            markPhoneCells(Array.from(row.cells), titleClass);
            markUntitled(row, untitled);

            if (row.dataset.rowColor === color) return;
            if (color) row.dataset.rowColor = color;
            else delete row.dataset.rowColor;
          }),
      [byId, titleClass, untitled],
    ),
  );
}

const isDataCell = (cell: HTMLTableCellElement) =>
  !Array.from(cell.classList).some((name) => name.startsWith('cell-_'));

const isActionCell = (cell: HTMLTableCellElement) =>
  cell.querySelector('button:not(.fb-cell-pencil, .fb-done-check)') !== null;

function isEmptyCell(cell: HTMLTableCellElement): boolean {
  const placeholder = cell.querySelector('.empty-cell')?.textContent ?? '';
  const text = (cell.textContent ?? '').replace(placeholder, '').trim();

  return !text && !cell.querySelector('img, input, .fb-relationship-cell__shimmer');
}

function markPhoneCells(cells: HTMLTableCellElement[], titleClass?: string) {
  const data = cells.filter(isDataCell);
  const title = titleClass ? data.find((cell) => cell.classList.contains(titleClass)) : undefined;
  const lead = title ?? data[0];
  const actions = data.filter((cell) => cell !== lead && isActionCell(cell));
  const meta = data
    .filter((cell) => cell !== lead && !actions.includes(cell) && !isEmptyCell(cell))
    .slice(0, 3);

  for (const cell of cells) {
    cell.toggleAttribute('data-title-cell', cell === title);
    cell.toggleAttribute('data-plain-link', title !== undefined && cell !== title);
    cell.toggleAttribute('data-phone-title', cell === lead);
    cell.toggleAttribute('data-phone-action', actions.includes(cell));

    const index = meta.indexOf(cell);

    if (index < 0) delete cell.dataset.phoneMeta;
    else if (cell.dataset.phoneMeta !== String(index + 1)) {
      cell.dataset.phoneMeta = String(index + 1);
    }
  }
}

function tabToHandle(event: KeyboardEvent<HTMLDivElement>) {
  const target = event.target;

  if (event.key !== 'Tab' || event.shiftKey || !(target instanceof HTMLElement)) return;
  if (target.matches(`.${baseClass}__resize`)) return;

  const handle = target
    .closest('thead th')
    ?.querySelector<HTMLElement>(`:scope > .${baseClass}__resize`);

  if (!handle) return;

  event.preventDefault();
  handle.focus();
}

function ColumnWidthsStyle({
  grid,
  sticky,
  widths,
}: {
  grid: string;
  sticky: number;
  widths: ColumnWidths;
}) {
  const ref = useRef<HTMLStyleElement>(null);
  const columns = JSON.stringify(Object.keys(widths));
  const css = columnWidthsCss(widths, sticky, grid);
  const rendered = useRef({ columns, css });

  if (rendered.current.columns !== columns) rendered.current = { columns, css };

  useLayoutEffect(() => {
    const element = ref.current;

    if (element && !updateColumnWidths(element.sheet, widths, sticky)) element.textContent = css;
  }, [css, sticky, widths]);

  return <style ref={ref}>{rendered.current.css}</style>;
}

/**
 * Payload's list table with FrogBot's grid on top: every column at its type's width or the width
 * someone resized it to, in grouped and plain lists alike, with the title taking the spare room up
 * to 480 px and a filler cell the rest; a resize handle in each header cell; the row height; a
 * fade at the right edge while more columns sit off screen; each row's `rowColors` pill; and
 * dimmed rows while `pending`.
 */
export function ListGrid({
  children,
  pending,
  rowColors,
}: {
  children: ReactNode;
  pending?: boolean;
  /** Each row's option color by record id, for the pill at its left edge. */
  rowColors?: Record<string, string>;
}) {
  const { phoneLayout, rowHeight, settings, widths } = useListGrid();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const { available, cells, controls } = useGridMeasure(ref);
  const resolved: ColumnWidths = { ...settings.defaultWidths, ...widths };
  const columns = [...new Set(cells.map(headerAccessor))];
  const title = settings.titleColumn;

  useRowMarks(ref, rowColors, title);
  usePhoneSelect(ref, phoneLayout === 'rows');

  if (title && columns.includes(title) && available > 0) {
    resolved[title] = fitTitleWidth({
      available,
      locked: widths[title] !== undefined,
      title: resolved[title] ?? 0,
      used: columns.reduce((sum, accessor) => sum + (resolved[accessor] ?? 0), controls),
    });
  }

  const sticky = controls + (columns[0] ? (resolved[columns[0]] ?? 0) : 0);
  const custom = typeof rowHeight === 'number';
  const lines = Math.max(1, Math.floor((rowHeightPx(rowHeight) - 28) / 28) + 1);

  return (
    <div
      className={baseClass}
      data-list-grid={id}
      data-pending={pending ? '' : undefined}
      data-phone-rows={phoneLayout === 'rows' ? '' : undefined}
      data-row-height={custom ? 'custom' : rowHeight}
      data-row-lines={custom && lines > 2 ? Math.min(lines, 4) : undefined}
      data-row-wrap={lines > 1 ? '' : undefined}
      onKeyDownCapture={tabToHandle}
      ref={ref}
      style={custom ? ({ '--fb-row-height': `${rowHeight}px` } as CSSProperties) : undefined}
    >
      <ColumnWidthsStyle grid={id} sticky={sticky} widths={resolved} />
      {children}
      {cells.map((cell) =>
        createPortal(
          <ResizeHandle accessor={headerAccessor(cell)} cell={cell} />,
          cell,
          `${cell.closest('table')?.id ?? ''}:${headerAccessor(cell)}`,
        ),
      )}
    </div>
  );
}

function ResizeHandle({ accessor, cell }: { accessor: string; cell: HTMLTableCellElement }) {
  const { getWidth, resize, save, widths } = useListGrid();
  const drag = useRef<{ width: number; x: number } | null>(null);
  const [active, setActive] = useState(false);
  const label = cell.querySelector('.sort-column__label')?.textContent?.trim() || accessor;
  const width = () => getWidth(accessor) ?? cell.getBoundingClientRect().width;
  const direction = () => (getComputedStyle(cell).direction === 'rtl' ? -1 : 1);

  const end = () => {
    if (!drag.current) return;

    drag.current = null;
    setActive(false);
    save();
  };

  const fit = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    const grid = cell.closest<HTMLElement>(`.${baseClass}`);

    event.preventDefault();
    event.stopPropagation();

    if (!grid) return;

    void loadColumn(grid, accessor).then(() => {
      if (!grid.isConnected) return;

      resize(accessor, fitWidth(measureColumn(grid, accessor)));
      save();
    });
  };

  /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- a focusable separator is ARIA's window splitter widget */
  return (
    <div
      aria-label={`Resize ${label}`}
      aria-orientation="vertical"
      aria-valuemax={COLUMN_WIDTH.max}
      aria-valuemin={COLUMN_WIDTH.min}
      aria-valuenow={Math.round(widths[accessor] ?? cell.getBoundingClientRect().width)}
      className={`${baseClass}__resize`}
      data-active={active ? '' : undefined}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={fit}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === 'Enter') {
          fit(event);

          return;
        }

        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

        event.preventDefault();
        event.stopPropagation();

        resize(
          accessor,
          width() + (event.key === 'ArrowRight' ? 1 : -1) * direction() * COLUMN_WIDTH.step,
        );
      }}
      onKeyUp={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') save();
      }}
      onPointerCancel={end}
      onPointerDown={(event) => {
        if (event.button !== 0) return;

        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { width: cell.getBoundingClientRect().width, x: event.clientX };
        setActive(true);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;

        resize(accessor, drag.current.width + (event.clientX - drag.current.x) * direction());
      }}
      onPointerUp={end}
      role="separator"
      tabIndex={0}
    />
  );
  /* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
}
