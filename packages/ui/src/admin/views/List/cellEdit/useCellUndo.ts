'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useLocale, useTranslation } from '@payloadcms/ui';
import type { ClientField, Data } from 'payload';
import { useCallback } from 'react';

import { resolveFieldAtPath } from '../../fieldPath.js';
import { useTranslate } from '../../notify.js';
import { useRecordLabels } from '../../records/recordLabels.js';
import { useUndoableChange } from '../../undo/useUndoableChange.js';
import { cellChangeLabel } from './cellChangeLabel.js';

/** Offers Undo after one list cell was saved; Undo puts the cell's old value back. */
export function useCellUndo(
  collectionSlug: string,
): (change: {
  after: Data;
  before: Data;
  id: string;
  onReverted: () => void;
  path: string;
}) => void {
  const { getEntityConfig } = useConfig();
  const locale = useLocale();
  const { i18n } = useTranslation();
  const t = useTranslate();
  const undo = useUndoableChange();
  const labels = useRecordLabels();

  return useCallback(
    ({ after, before, id, onReverted, path }) => {
      const collection = getEntityConfig({ collectionSlug });
      const field = resolveFieldAtPath<ClientField>(collection?.fields ?? [], path)?.field;

      if (!field) return;

      const drafts = Boolean(collection?.versions?.drafts);

      undo.offer({
        changes: [
          undo.record({
            before: { ...before, ...(drafts ? { _status: 'draft' } : {}) },
            collectionSlug,
            id,
            onReverted,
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
    [collectionSlug, getEntityConfig, i18n, labels, locale?.code, t, undo],
  );
}
