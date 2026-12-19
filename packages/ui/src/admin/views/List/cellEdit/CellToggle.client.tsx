'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useLocale, useRouter, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { createContext, type ReactNode, use, useRef, useTransition } from 'react';

import { setPath } from '../../cells.js';
import { type Translate } from '../../notify.js';
import { useRecordPanel } from '../../panel/RecordPanelProvider.client.js';
import { useRecordLabels } from '../../records/recordLabels.js';
import { useSaveRecord } from '../../records/saveRecord.js';
import { useUndoableChange } from '../../undo/useUndoableChange.js';
import { cellChangeLabel } from './cellChangeLabel.js';
import { resolveFieldAtPath } from './fieldPath.js';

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
  const router = useRouter();
  const panel = useRecordPanel();
  const undo = useUndoableChange();
  const labels = useRecordLabels();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const [, startTransition] = useTransition();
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

    const { pathname, search } = window.location;

    startTransition(() => router.replace(`${pathname}${search}`, { scroll: false }));
  };

  const offerUndo = (
    rowId: string,
    path: string,
    value: boolean,
    before: boolean,
    show: (v: boolean) => void,
  ) =>
    undo.offer({
      changes: [
        undo.record({
          before: patchOf(path, before),
          collectionSlug,
          id: rowId,
          onReverted: () => {
            show(before);
            refresh(rowId);
          },
          save: { extraQuery },
        }),
      ],
      kind: 'edited',
      label: (count) =>
        count > 1
          ? t('frogbot:toastChangedMany', { count, objects: labels(collectionSlug).plural })
          : cellChangeLabel({
              after: setPath(path, value),
              field: resolveFieldAtPath<ClientField>(collection?.fields ?? [], path)?.field ?? {
                name: path,
                type: 'checkbox',
              },
              label: (text) => getTranslation(text, i18n),
              path,
              t,
            }),
      view: `list:${collectionSlug}`,
    });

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
            if (before !== value) offerUndo(rowId, path, value, before, show);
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
