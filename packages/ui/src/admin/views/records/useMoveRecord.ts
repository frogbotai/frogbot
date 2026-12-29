'use client';

import { useCallback } from 'react';

import { useTranslate } from '../notify.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { useRecordLabels } from './recordLabels.js';
import type { SavePatch } from './saveQueue.js';
import { type SavedDoc, useSaveRecord } from './saveRecord.js';

const TOASTS = {
  moved: 'frogbot:toastMoved',
  resized: 'frogbot:toastResized',
  scheduled: 'frogbot:toastScheduled',
} as const;

export type MoveRecordProps = {
  /** What the paths in `patch` held before the move, for Undo to save back; `null` for an empty one. */
  before: SavePatch;
  id: number | string;
  /** Picks the toast's words: Moved … to, Resized … to, or Scheduled … for. @default 'moved' */
  kind?: keyof typeof TOASTS;
  /** Puts the record Undo saved back on screen. @default onSaved */
  onReverted?: (doc: SavedDoc) => void;
  /** Puts the saved record on screen, at depth 1. Hooks may have changed other fields too. */
  onSaved: (doc: SavedDoc) => void;
  /** Runs after a successful Undo, such as to scroll back to the record. */
  onUndone?: () => void;
  /** The paths to save, as the nested object a REST `PATCH` takes. */
  patch: SavePatch;
  /** What Retry on a failed save's toast runs. @default the same move again */
  retry?: () => void;
  /** Where the record went, as the toast names it, such as `Friday`. */
  target: (doc: SavedDoc) => string;
  /** The record's title, as the toast names it. */
  title: string;
};

/**
 * Moves a record in a view: saves `patch`, hands the saved document to `onSaved`, then shows a
 * toast such as "Moved Fix login to Friday" whose Undo saves `before` back. Moves of one kind in
 * the same `view` share a toast, which counts them. A failed save toasts the server's message with
 * Retry, offers no Undo and rejects, so the view can put the record back. It is `useSaveRecord`
 * and `useUndoableChange` together; use those two for a change this one doesn't fit.
 */
export function useMoveRecord({
  collectionSlug,
  view,
}: {
  collectionSlug: string;
  /** Names the view, such as `calendar:tasks`, so its toasts never count another view's moves. */
  view: string;
}): (move: MoveRecordProps) => Promise<SavedDoc> {
  const saveRecord = useSaveRecord();
  const undo = useUndoableChange();
  const labels = useRecordLabels();
  const t = useTranslate();

  return useCallback(
    async function move(props: MoveRecordProps): Promise<SavedDoc> {
      const { before, id, kind = 'moved', onSaved, onUndone, patch, target, title } = props;
      const doc = await saveRecord({
        collectionSlug,
        depth: 1,
        id,
        patch,
        retry: props.retry ?? (() => void move(props).catch(() => undefined)),
      });

      onSaved(doc);

      undo.offer({
        changes: [
          undo.record({
            before,
            collectionSlug,
            id,
            onReverted: props.onReverted ?? onSaved,
            save: { depth: 1 },
            since: typeof doc.updatedAt === 'string' ? doc.updatedAt : undefined,
          }),
        ],
        kind,
        label: (count) =>
          count > 1
            ? t(`${TOASTS[kind]}Many`, { count, objects: labels(collectionSlug).plural })
            : t(TOASTS[kind], { target: target(doc), title }),
        onUndone,
        view,
      });

      return doc;
    },
    [collectionSlug, labels, saveRecord, t, undo, view],
  );
}
