'use client';

import { getTranslation } from '@payloadcms/translations';
import { EditIcon, useAuth, useConfig, useLocale, useRouter, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { type RefObject, useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';

import { Tooltip } from '../../../../components/tooltip.js';
import { copyText } from '../../../../lib/copy-text.js';
import { type Translate } from '../../notify.js';
import { useRecordPanel } from '../../panel/RecordPanelProvider.client.js';
import { rowRecordId } from '../../panel/recordSteps.js';
import type { RecordPanelCellEdit } from '../../panel/types.js';
import { useRecordLabels } from '../../records/recordLabels.js';
import { useUndoableChange } from '../../undo/useUndoableChange.js';
import { cellChangeLabel } from './cellChangeLabel.js';
import { cellCopyText, isCellCopy } from './cellCopy.js';
import { CellEditor, type CellEditorDone, type CellEditorSaved } from './CellEditor.client.js';
import { resolveFieldAtPath } from './fieldPath.js';

/** Title fields whose pencil reads "Rename"; any other kind reads "Edit". */
const RENAME_TYPES = new Set(['text', 'textarea', 'email']);

type ActiveCell = {
  cell: HTMLTableCellElement;
  column: string;
  initialText?: string;
  pendingDone?: Exclude<CellEditorDone, 'cancel'>;
  rowId: string;
  selectAll?: boolean;
};

const ROWS = '.table:not(.table--drag-preview) tbody > tr';

const EDITOR_LAYERS =
  '.fb-cell-editor, .fb-cell-popover, .rs__menu, .rs__menu-portal, .react-datepicker, .react-datepicker-popper, #date-time-picker-portal, .popup__content, [role="dialog"], [data-sonner-toaster], .payload__modal-item';

function editableCells(container: HTMLElement): HTMLTableCellElement[] {
  return Array.from(
    container.querySelectorAll<HTMLTableCellElement>(`${ROWS} > td[data-cell-edit]`),
  );
}

function toActive(td: HTMLTableCellElement, initialText?: string): ActiveCell | undefined {
  const id = td.parentElement ? rowRecordId(td.parentElement) : undefined;
  const column = td.dataset.cellEdit;

  return id && column ? { cell: td, column, initialText, rowId: id } : undefined;
}

function cellKey(cell: Pick<ActiveCell, 'column' | 'rowId'>): string {
  return `${cell.rowId}:${cell.column}`;
}

function isPrintable(event: KeyboardEvent): boolean {
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
};

function neighborCell(td: HTMLTableCellElement, event: KeyboardEvent) {
  const move = ARROWS[event.key];
  const row = td.parentElement;

  if (!move || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return undefined;
  if (td.closest('[role="grid"]') || !(row instanceof HTMLTableRowElement)) return undefined;

  const rows = Array.from(row.parentElement?.children ?? []);
  const target = rows[rows.indexOf(row) + move[0]];

  return target instanceof HTMLTableRowElement ? target.cells[td.cellIndex + move[1]] : undefined;
}

function focusCell(td: HTMLTableCellElement | undefined) {
  if (!td) return;
  if (!td.hasAttribute('tabindex')) td.setAttribute('tabindex', '-1');
  td.focus();
}

/**
 * Turns a list's editable columns into cells that edit in place. Checkbox cells toggle themselves
 * through `CellToggleProvider`, so they are left out here. Rows stay Payload's
 * server-rendered cells; only the cell being edited mounts a `CellEditor`. Click, Enter, F2 or
 * typing on a focused cell starts an edit, and Cmd/Ctrl+C copies its whole text; Tab saves and moves on, wrapping to the next row. A
 * saved cell keeps its editor, read-only, until the refreshed rows arrive, so the new value never
 * flashes back to the old one. Each save offers Undo, which puts the cell's old value back.
 */
export function CellEditing({
  cells,
  collectionSlug,
  columns,
  containerRef,
  values,
}: {
  /** The columns each row can edit, by row id, when that depends on the record. */
  cells?: Record<string, string[]>;
  collectionSlug: string;
  columns: string[];
  containerRef: RefObject<HTMLDivElement | null>;
  /** Each row's own values for the editable columns, by row id and path. */
  values?: Record<string, Record<string, unknown>>;
}) {
  const { getEntityConfig } = useConfig();
  const { permissions } = useAuth();
  const router = useRouter();
  const panel = useRecordPanel();
  const locale = useLocale();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const undo = useUndoableChange();
  const labels = useRecordLabels();
  const [active, setActive] = useState<ActiveCell>();
  const [settling, setSettling] = useState<ActiveCell[]>([]);
  const [titleCells, setTitleCells] = useState<HTMLTableCellElement[]>([]);
  const [refreshing, startTransition] = useTransition();
  const refreshSeen = useRef(false);
  const handleRef = useRef<RecordPanelCellEdit | null>(null);
  const activeRef = useRef(active);
  const panelRef = useRef(panel);
  const collection = getEntityConfig({ collectionSlug });
  const fields = collection?.fields ?? [];
  const drafts = Boolean(collection?.versions?.drafts);
  const title = collection?.admin?.useAsTitle;
  const columnsKey = columns
    .filter((path) => resolveFieldAtPath<ClientField>(fields, path)?.field.type !== 'checkbox')
    .join('\n');

  const cellsKey = cells ? JSON.stringify(cells) : '';

  useEffect(() => {
    activeRef.current = active;
    panelRef.current = panel;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const paths = columnsKey ? columnsKey.split('\n') : [];
    const byRow = cellsKey ? (JSON.parse(cellsKey) as Record<string, string[]>) : undefined;
    const byClass = new Map(
      paths.flatMap((path) => [
        [`cell-${path}`, path],
        [`cell-${path.replace(/\./g, '__')}`, path],
      ]),
    );

    const mark = () => {
      container.querySelectorAll<HTMLTableCellElement>(`${ROWS} > td`).forEach((td) => {
        const className = [...td.classList].find((name) => byClass.has(name));
        const id = td.parentElement ? rowRecordId(td.parentElement) : undefined;
        const column = className && byClass.get(className);
        const allowed =
          id &&
          column &&
          (column === title || !td.classList.contains('cell--linked')) &&
          (!byRow || byRow[id]?.includes(column));

        const path = allowed ? column : undefined;

        if (path && path === title) td.dataset.cellEditClick = 'false';
        else delete td.dataset.cellEditClick;

        if (td.dataset.cellEdit === path) return;
        if (path) td.dataset.cellEdit = path;
        else delete td.dataset.cellEdit;
      });

      const titled = Array.from(
        container.querySelectorAll<HTMLTableCellElement>(
          `${ROWS} > td[data-cell-edit-click="false"]`,
        ),
      );

      setTitleCells((current) =>
        current.length === titled.length && current.every((td, i) => td === titled[i])
          ? current
          : titled,
      );

      const current = activeRef.current;
      if (!current || current.cell.isConnected) return;

      const moved = editableCells(container).find(
        (td) => td.dataset.cellEdit === current.column && toActive(td)?.rowId === current.rowId,
      );

      activeRef.current = moved && { ...current, cell: moved };
      setActive(activeRef.current);
      if (moved) focusCell(moved);
    };

    mark();
    const observer = new MutationObserver(mark);

    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [cellsKey, columnsKey, containerRef, title]);

  const queueKey = useCallback((event: KeyboardEvent) => {
    const { key, shiftKey } = event;
    const done =
      key === 'Enter' ? 'saved' : key === 'Tab' ? (shiftKey ? 'prev' : 'next') : undefined;

    setActive((current) => {
      if (!current || key === 'Escape') return undefined;
      if (done) return { ...current, pendingDone: done };
      if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'a') {
        return { ...current, initialText: undefined, selectAll: true };
      }

      return isPrintable(event)
        ? { ...current, initialText: `${current.initialText ?? ''}${key}` }
        : current;
    });
  }, []);

  const commit = useCallback(async () => handleRef.current?.commit() ?? true, []);

  const start = useCallback(
    async (next: ActiveCell) => {
      const current = activeRef.current;

      if (current?.rowId === next.rowId && current.column === next.column) return;
      if (current && !(await commit())) return;

      panelRef.current.guard(() => {
        activeRef.current = next;
        setActive(next);
        focusCell(next.cell);
      }, next.rowId);
    },
    [commit],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const td = target?.closest<HTMLTableCellElement>('td[data-cell-edit]');

      if (!td || !container.contains(td) || event.button !== 0) return;
      if (td.dataset.cellEditClick === 'false') return;
      if (target?.closest('.fb-cell-editor, a, button, input, label, [role="checkbox"]')) return;

      const next = toActive(td);

      if (next) void start(next);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const td = event.target;

      if (event.defaultPrevented || !(td instanceof HTMLTableCellElement)) return;
      if (!container.contains(td)) return;

      if (activeRef.current?.cell === td) {
        event.preventDefault();
        queueKey(event);

        return;
      }

      if (!activeRef.current && isCellCopy(event)) {
        const text = cellCopyText(td);

        if (!text) return;
        event.preventDefault();

        void copyText(text).then(() => {
          if (document.activeElement !== td && td.isConnected) focusCell(td);
        });

        return;
      }

      const rowId = td.parentElement ? rowRecordId(td.parentElement) : undefined;

      if (event.key === ' ' && rowId && td.closest('tbody')) {
        event.preventDefault();
        panelRef.current.open(rowId);

        return;
      }

      const neighbor = neighborCell(td, event);

      if (neighbor) {
        event.preventDefault();
        focusCell(neighbor);

        return;
      }

      const starts = event.key === 'Enter' || event.key === 'F2' || isPrintable(event);
      const next = starts ? toActive(td, isPrintable(event) ? event.key : undefined) : undefined;

      if (!next) return;
      event.preventDefault();
      void start(next);
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;

      if (!activeRef.current || !target || target.closest(EDITOR_LAYERS)) return;
      if (target.closest('td[data-cell-edit]') && container.contains(target)) return;

      void commit().then((saved) => {
        if (saved) setActive(undefined);
      });
    };

    container.addEventListener('click', onClick);
    container.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);

    return () => {
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [commit, containerRef, queueKey, start]);

  useEffect(() => {
    if (refreshing) {
      refreshSeen.current = true;

      return;
    }

    if (!refreshSeen.current) return;
    refreshSeen.current = false;
    setSettling([]);
  }, [refreshing]);

  const refresh = useCallback(
    (id: string | undefined) => {
      if (id) panelRef.current.reload(id);

      const { pathname, search } = window.location;

      startTransition(() => router.replace(`${pathname}${search}`, { scroll: false }));
    },
    [router],
  );

  const onSaved = useCallback(
    ({ after, before, id, path }: CellEditorSaved) => {
      const saved = activeRef.current;

      if (saved) {
        setSettling((current) => [
          ...current.filter((cell) => cellKey(cell) !== cellKey(saved)),
          saved,
        ]);
      }

      refresh(id);

      const field = resolveFieldAtPath<ClientField>(
        getEntityConfig({ collectionSlug })?.fields ?? [],
        path,
      )?.field;

      if (!field) return;

      undo.offer({
        changes: [
          undo.record({
            before: { ...before, ...(drafts ? { _status: 'draft' } : {}) },
            collectionSlug,
            id,
            onReverted: () => refresh(id),
            save: { extraQuery: { locale: locale?.code, ...(drafts ? { draft: true } : {}) } },
          }),
        ],
        kind: 'edited',
        label: (count) =>
          count > 1
            ? t('frogbot:toastChangedMany', { count, objects: labels(collectionSlug).plural })
            : cellChangeLabel({
                after,
                field,
                label: (value) => getTranslation(value, i18n),
                path,
                t,
              }),
        view: `list:${collectionSlug}`,
      });
    },
    [collectionSlug, drafts, getEntityConfig, i18n, labels, locale?.code, refresh, t, undo],
  );

  const onDone = useCallback(
    (done: CellEditorDone) => {
      const container = containerRef.current;
      const current = activeRef.current;
      if (!container || !current) return;

      const cells = editableCells(container);
      const td = current.cell;
      const index = cells.indexOf(td);
      const step = done === 'next' ? 1 : done === 'prev' ? -1 : 0;
      const next = step && index !== -1 ? cells[index + step] : undefined;
      const following = next ? toActive(next) : undefined;

      activeRef.current = following;
      setActive(following);
      if (following) {
        focusCell(following.cell);

        return;
      }

      focusCell(td);

      window.requestAnimationFrame(() => {
        const lost = !document.activeElement || document.activeElement === document.body;

        if (lost && !activeRef.current) focusCell(td);
      });
    },
    [containerRef],
  );

  const editors = [
    ...settling
      .filter((cell) => !active || cellKey(cell) !== cellKey(active))
      .map((cell) => ({ cell, settled: true })),
    ...(active ? [{ cell: active, settled: false }] : []),
  ];

  const titleType = title ? resolveFieldAtPath<ClientField>(fields, title)?.field.type : undefined;
  const pencilLabel = !titleType || RENAME_TYPES.has(titleType) ? 'Rename' : 'Edit';

  const pencils = titleCells.map((td) =>
    createPortal(
      <Tooltip label={pencilLabel}>
        <button
          aria-label={pencilLabel}
          className="fb-cell-pencil fb-slide-up-1"
          onClick={(event) => {
            event.stopPropagation();

            const next = toActive(td);

            if (next) void start(next);
          }}
          type="button"
        >
          <EditIcon />
        </button>
      </Tooltip>,
      td,
      `pencil:${td.parentElement ? rowRecordId(td.parentElement) : ''}`,
    ),
  );

  return [
    ...pencils,
    ...editors.map(({ cell, settled }) => {
      const found = resolveFieldAtPath<ClientField>(fields, cell.column);

      if (!found) return null;

      const parentPath = found.parents.flatMap(({ name }) => (name ? [name] : [])).join('.');
      const key = cellKey(cell);

      return createPortal(
        <CellEditor
          collectionSlug={collectionSlug}
          field={found.field}
          handleRef={handleRef}
          id={cell.rowId}
          initialText={cell.initialText}
          pendingDone={cell.pendingDone}
          selectAll={cell.selectAll}
          settling={settled}
          values={values?.[cell.rowId]}
          onDone={onDone}
          onSaved={onSaved}
          parentPath={parentPath}
          path={cell.column}
          permissions={permissions?.collections?.[collectionSlug]}
        />,
        cell.cell,
        key,
      );
    }),
  ];
}
