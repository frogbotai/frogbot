'use client';

import { useConfig, useLocale } from '@payloadcms/ui';
import { createContext, type ReactNode, use, useRef } from 'react';

import { setPath } from '../../cells.js';
import { useRecordPanel } from '../../panel/recordPanelContext.client.js';
import { useSaveRecord } from '../../records/saveRecord.js';
import { usePageRefresh } from '../../records/useLiveRefresh.js';
import { useCellUndo } from './useCellUndo.js';

type CellToggleContext = {
  canEdit: (rowId: string, path: string) => boolean;
  save: (rowId: string, path: string, value: boolean, show: (value: boolean) => void) => void;
};

const Context = createContext<CellToggleContext | null>(null);

/**
 * Lets a list's editable checkbox cells save in place with one click: one `PATCH` with the new
 * value through the page's per-record save queue, as a draft where the collection has drafts, so validation, hooks and access run as on
 * the edit page. Each saved toggle offers Undo, which puts the old value back the same way.
 */
export function CellToggleProvider({
  cells,
  children,
  collectionSlug,
  columns,
}: {
  cells?: Record<string, string[]>;
  children: ReactNode;
  collectionSlug: string;
  columns: string[];
}) {
  const { getEntityConfig } = useConfig();
  const saveRecord = useSaveRecord();
  const locale = useLocale();
  const refreshPage = usePageRefresh();
  const panel = useRecordPanel();
  const offerUndo = useCellUndo(collectionSlug);
  const unsaved = useRef(new Map<string, { before: boolean; token: number }>());
  const collection = getEntityConfig({ collectionSlug });
  const drafts = Boolean(collection?.versions?.drafts);
  const extraQuery = { locale: locale?.code, ...(drafts ? { draft: true } : {}) };
  const patchOf = (path: string, value: boolean) => ({
    ...setPath(path, value),
    ...(drafts ? { _status: 'draft' } : {}),
  });

  const refresh = (rowId: string) => {
    panel.reload(rowId);
    void refreshPage();
  };

  const save: CellToggleContext['save'] = (rowId, path, value, show) =>
    panel.guard(
      () => {
        const key = `${rowId}\n${path}`;
        const token = (unsaved.current.get(key)?.token ?? 0) + 1;
        const before = unsaved.current.get(key)?.before ?? !value;

        unsaved.current.set(key, { before, token });
        show(value);

        const settle = (failed: boolean) => {
          if (unsaved.current.get(key)?.token !== token) return false;
          unsaved.current.delete(key);
          if (failed) show(before);

          return true;
        };

        void saveRecord({
          collectionSlug,
          extraQuery,
          id: rowId,
          patch: patchOf(path, value),
          retry: () => save(rowId, path, value, show),
        }).then(
          () => {
            if (!settle(false)) return;
            refresh(rowId);

            if (before === value) return;

            offerUndo({
              after: setPath(path, value),
              before: setPath(path, before),
              id: rowId,
              onReverted: () => {
                show(before);
                refresh(rowId);
              },
              path,
            });
          },
          () => void settle(true),
        );
      },
      { record: rowId },
    );

  const context: CellToggleContext = {
    canEdit: (rowId, path) =>
      columns.includes(path) && (!cells || Boolean(cells[rowId]?.includes(path))),
    save,
  };

  return <Context value={context}>{children}</Context>;
}

/**
 * Saves a checkbox cell's new value, or `undefined` when this person can't edit the cell here.
 * `show` sets the value the cell shows: the new one once any unsaved panel edits are dealt with,
 * and, if the save fails, the value from before the first of that cell's unsaved clicks.
 */
export function useCellToggle(
  rowId: string | undefined,
  path: string | undefined,
): ((value: boolean, show: (value: boolean) => void) => void) | undefined {
  const context = use(Context);

  if (!context || !rowId || !path || !context.canEdit(rowId, path)) return undefined;

  return (value, show) => context.save(rowId, path, value, show);
}
