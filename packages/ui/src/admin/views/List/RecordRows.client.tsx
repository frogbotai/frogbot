'use client';

import { type ReactNode, type RefObject, useEffect, useMemo, useRef } from 'react';

import { useRecordPanel } from '../panel/RecordPanelProvider.client.js';
import { rowRecordId } from '../panel/recordSteps.js';
import { DoneRecordsProvider } from '../records/DoneRecords.client.js';
import { CellEditing } from './cellEdit/CellEditing.client.js';
import { CellToggleProvider } from './cellEdit/CellToggle.client.js';
import { useRangeSelect } from './grid/useRangeSelect.js';
import { ListDoneChecks } from './ListDoneChecks.client.js';

function useRecordRows(doneIds: string[] | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const key = doneIds?.join('\n') ?? '';
  const { openId } = useRecordPanel();

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const done = new Set(key ? key.split('\n') : []);

    const mark = () => {
      container
        .querySelectorAll<HTMLElement>('.table:not(.table--drag-preview) tbody > tr')
        .forEach((row) => {
          const id = rowRecordId(row);
          row.toggleAttribute('data-done', id !== undefined && done.has(id));
          row.toggleAttribute('data-selected', id !== undefined && id === openId);

          if (id !== undefined && id === openId) row.setAttribute('aria-current', 'true');
          else row.removeAttribute('aria-current');
        });
    };

    mark();
    const observer = new MutationObserver(mark);
    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [key, openId]);

  return ref;
}

/**
 * The list's rows with what FrogBot adds to Payload's cells: done and open-record marks, done
 * checks, in-place cell editing, and whatever renders after the table, such as the add row and
 * the footer totals, which receive the rows' container.
 */
export function RecordRows({
  cellValues,
  checks,
  children,
  collectionSlug,
  doneEditable,
  doneIds,
  editableCells,
  editableColumns,
  footer,
}: {
  checks: boolean;
  children: ReactNode;
  collectionSlug: string;
  doneEditable?: string[];
  doneIds?: string[];
  editableCells?: Record<string, string[]>;
  editableColumns?: string[];
  footer?: (containerRef: RefObject<HTMLDivElement | null>) => ReactNode;
  cellValues?: Record<string, Record<string, unknown>>;
}) {
  const ref = useRecordRows(doneIds);

  useRangeSelect(ref);
  const key = doneIds?.join('\n') ?? '';
  const done = useMemo(() => new Set(key ? key.split('\n') : []), [key]);

  return (
    <DoneRecordsProvider value={done}>
      <div ref={ref}>
        {editableColumns?.length ? (
          <CellToggleProvider
            cells={editableCells}
            collectionSlug={collectionSlug}
            columns={editableColumns}
          >
            {children}
          </CellToggleProvider>
        ) : (
          children
        )}
      </div>
      {checks && doneIds ? (
        <ListDoneChecks
          collectionSlug={collectionSlug}
          containerRef={ref}
          doneEditable={doneEditable}
          doneIds={doneIds}
        />
      ) : null}
      {editableColumns?.length ? (
        <CellEditing
          cells={editableCells}
          collectionSlug={collectionSlug}
          columns={editableColumns}
          containerRef={ref}
          values={cellValues}
        />
      ) : null}
      {footer?.(ref)}
    </DoneRecordsProvider>
  );
}
