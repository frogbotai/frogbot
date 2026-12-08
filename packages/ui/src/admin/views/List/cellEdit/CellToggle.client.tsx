'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useLocale, useRouter, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { createContext, type ReactNode, use, useTransition } from 'react';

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

  const offerUndo = (rowId: string, path: string, value: boolean, show: (v: boolean) => void) =>
    undo.offer({
      changes: [
        undo.record({
          before: patchOf(path, !value),
          collectionSlug,
          id: rowId,
          onReverted: () => {
            show(!value);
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
    panel.guard(() => {
      show(value);

      void saveRecord({
        collectionSlug,
        extraQuery,
        id: rowId,
        patch: patchOf(path, value),
        retry: () => save(rowId, path, value, show),
      }).then(
        () => {
          refresh(rowId);
          offerUndo(rowId, path, value, show);
        },
        () => show(!value),
      );
    }, rowId);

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
 * and the old one again if the save fails.
 */
export function useCellToggle(
  rowId: string | undefined,
  path: string | undefined,
): ((value: boolean, show: (value: boolean) => void) => void) | undefined {
  const context = use(Context);

  if (!context || !rowId || !path || !context.canEdit(rowId, path)) return undefined;

  return (value, show) => context.save(rowId, path, value, show);
}
