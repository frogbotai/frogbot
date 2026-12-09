'use client';

import { useTranslation } from '@payloadcms/ui';
import type { PopulateType } from 'payload';
import { useRef, useState } from 'react';

import { setPath } from '../cells.js';
import { sentence, type Translate } from '../notify.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { useRecordLabels } from './recordLabels.js';
import { type SavedDoc, useSaveRecord } from './saveRecord.js';
import { isRecordDone } from './state.js';

/** How one toggle of a done checkbox ended. */
export type ToggleResult = 'failed' | 'saved' | 'superseded';

/**
 * Toggles a record's done checkbox with an ordinary update, so field access applies, through the
 * page's per-record save queue, and hands the saved document back, loaded with `populate` so a card
 * keeps its image. `isDone` shows the new value at once and keeps it until that record's own save
 * settles, so two quick toggles end in one state that matches the server. Marking a record done
 * offers Undo. `toggle` resolves `failed` when the save failed or the saved document doesn't hold
 * the new value, and `superseded` when a newer toggle of the same record started meanwhile, so the
 * caller keeps showing that one.
 */
export function useToggleDone<T extends Record<string, unknown> & { id: number | string }>({
  collectionSlug,
  onSaved,
  populate,
  useAsDone,
}: {
  collectionSlug: string;
  onSaved: (doc: T) => void;
  populate?: PopulateType;
  useAsDone?: string;
}) {
  const saveRecord = useSaveRecord();
  const labels = useRecordLabels();
  const undo = useUndoableChange();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const tokens = useRef(new Map<string, number>());

  const offerUndo = (row: Pick<T, 'id'>) => {
    if (!useAsDone) return;

    undo.offer({
      changes: [
        undo.record({
          before: setPath(useAsDone, false),
          collectionSlug,
          id: row.id,
          onReverted: (saved) => onSaved(saved as SavedDoc & T),
          save: { depth: 1, populate },
        }),
      ],
      kind: 'completed',
      label: (count) => {
        const { plural, singular } = labels(collectionSlug);

        return count > 1
          ? t('frogbot:toastCompletedMany', { count, objects: plural })
          : sentence(t('frogbot:toastCompleted', { object: singular }));
      },
      view: `done:${collectionSlug}`,
    });
  };

  const isDone = (row: Pick<T, 'id'> & Partial<T>): boolean =>
    shown[String(row.id)] ?? isRecordDone(row, useAsDone);

  const toggle = async (row: Pick<T, 'id'>, done: boolean): Promise<ToggleResult> => {
    if (!useAsDone) return 'failed';

    const id = String(row.id);
    const token = (tokens.current.get(id) ?? 0) + 1;

    tokens.current.set(id, token);
    setShown((current) => ({ ...current, [id]: done }));

    try {
      const doc = (await saveRecord({
        collectionSlug,
        depth: 1,
        id: row.id,
        patch: setPath(useAsDone, done),
        populate,
        retry: () => void toggle(row, done),
      })) as SavedDoc & T;

      onSaved(doc);

      if (tokens.current.get(id) !== token) return 'superseded';
      if (done && isRecordDone(doc, useAsDone)) offerUndo(row);

      return isRecordDone(doc, useAsDone) === done ? 'saved' : 'failed';
    } catch {
      return 'failed';
    } finally {
      if (tokens.current.get(id) === token) {
        tokens.current.delete(id);
        setShown(({ [id]: _settled, ...rest }) => rest);
      }
    }
  };

  return { isDone, toggle };
}
