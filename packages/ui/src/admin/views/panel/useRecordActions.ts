'use client';

import { useConfig, useDocumentInfo, useForm } from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { useEffect, useRef, useState } from 'react';

import { copyText } from '../../../lib/copy-text.js';
import { setPath } from '../cells.js';
import { type DeleteAccess, deleteAccess } from '../deleteAccess.js';
import { sentence, useNotify, useTranslate } from '../notify.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { SaveRecordError } from '../records/saveRecordError.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { useRecordPanel } from './recordPanelContext.client.js';
import { useSaveDraft } from './saveDraft.js';
import { panelSaveMode } from './status.js';

/**
 * What the record panel's header does with its record. `markDone` saves the form after its
 * `useAsDone` field changed, and `completing` is true until that save ends; marking it complete
 * offers Undo. `trash` moves the record to the trash and closes the panel at once; its Undo
 * restores the record and reopens it. `duplicate` opens the copy; its Undo removes the copy the way
 * `deleteMode` says and returns to the original.
 */
export function useRecordActions(useAsDone: string | undefined): {
  completing: boolean;
  copyLink: () => Promise<void>;
  /** What Delete does with the record; absent when the user may not delete it. */
  deleteMode: DeleteAccess['mode'];
  duplicate: () => Promise<void>;
  markDone: (done: boolean) => void;
  trash: () => Promise<void>;
} {
  const { config, getEntityConfig } = useConfig();
  const panel = useRecordPanel();
  const { submit } = useForm();
  const saveDraft = useSaveDraft();
  const notify = useNotify();
  const tr = useTranslate();
  const labels = useRecordLabels();
  const saveRecord = useSaveRecord();
  const undo = useUndoableChange();
  const [completing, setCompleting] = useState<'idle' | 'pending' | 'saving'>('idle');
  const completed = useRef(false);
  const {
    collectionSlug = panel.collectionSlug,
    hasDeletePermission,
    hasTrashPermission,
    id,
  } = useDocumentInfo();

  const collectionConfig = getEntityConfig({ collectionSlug });
  const saveMode = panelSaveMode(collectionConfig);
  const isEditing = id !== undefined && id !== null && id !== '';
  const { mode: deleteMode } = deleteAccess({
    hasDeletePermission,
    hasTrashPermission,
    trash: collectionConfig.trash,
  });

  useEffect(() => {
    if (completing !== 'pending') return;
    setCompleting('saving');

    const saved = saveMode.drafts
      ? saveDraft({ autosave: saveMode.autosave })
      : Promise.resolve(submit({ disableSuccessStatus: true })).then((result) =>
          Boolean(result?.res.ok),
        );

    void saved
      .then((ok) => {
        if (completed.current && ok) offerUndoComplete.current();
      })
      .finally(() => setCompleting('idle'));
  }, [completing, saveDraft, saveMode.autosave, saveMode.drafts, submit]);

  const undoLabel = (kind: 'completed' | 'deleted' | 'duplicated') => (count: number) => {
    const { plural: objects, singular } = labels(collectionSlug);

    if (count > 1) {
      return tr(
        kind === 'duplicated'
          ? 'frogbot:toastAddedMany'
          : `frogbot:toast${kind === 'completed' ? 'Completed' : 'Deleted'}Many`,
        { count, objects },
      );
    }

    const key = {
      completed: 'toastCompleted',
      deleted: 'toastDeleted',
      duplicated: 'toastDuplicated',
    }[kind];

    return sentence(tr(`frogbot:${key}`, { object: singular }));
  };

  const restored = (doc: SavedDoc) => panel.notify({ doc, operation: 'update', type: 'saved' });

  const offerUndoComplete = useRef(() => {});

  offerUndoComplete.current = () => {
    if (!useAsDone || !isEditing) return;

    const recordId = id;

    undo.offer({
      changes: [
        undo.record({
          before: setPath(useAsDone, false),
          collectionSlug,
          id: recordId,
          onReverted: (doc) => {
            restored(doc);
            panel.reload(recordId);
          },
          ...(saveMode.drafts
            ? {
                save: {
                  extraQuery: { draft: true, ...(saveMode.autosave ? { autosave: true } : {}) },
                },
              }
            : {}),
        }),
      ],
      kind: 'completed',
      label: undoLabel('completed'),
      view: `done:${collectionSlug}`,
    });
  };

  const trash = async () => {
    if (!isEditing) return;

    const recordId = id;

    try {
      await saveRecord({
        collectionSlug,
        id: recordId,
        patch: { deletedAt: new Date().toISOString() },
        retry: () => void trash(),
      });
    } catch {
      return;
    }

    panel.notify({ id: recordId, type: 'deleted' });
    panel.reset();

    undo.offer({
      changes: [
        undo.record({
          before: { deletedAt: null },
          collectionSlug,
          id: recordId,
          onReverted: restored,
          save: { extraQuery: { trash: true } },
        }),
      ],
      kind: 'deleted',
      label: undoLabel('deleted'),
      onUndone: () => panel.open(recordId),
      view: `panel:${collectionSlug}`,
    });
  };

  const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('record', panel.recordParam(id ?? ''));

    if (await copyText(url.toString())) notify.success('frogbot:toastLinkCopied');
    else notify.error(tr('frogbot:toastCouldNotCopy'));
  };

  const duplicate = async () => {
    if (!isEditing) return;

    const original = id;
    const object = labels(collectionSlug).singular;
    let copy: { id: number | string } | undefined;

    try {
      const response = await fetch(
        formatAdminURL({
          apiRoute: config.routes.api,
          path: `/${collectionSlug}/${encodeURIComponent(String(original))}/duplicate?depth=1`,
        }),
        { credentials: 'include', headers: { 'Content-Type': 'application/json' }, method: 'POST' },
      );

      const result = (await response.json().catch(() => ({}))) as {
        doc?: { id: number | string };
      };

      if (!response.ok) throw new SaveRecordError(response.statusText, response.status, result);
      if (!result.doc) throw new Error(tr('frogbot:toastCouldNotAdd', { object }));

      copy = result.doc;
    } catch (error) {
      notify.error(error, {
        fallback: tr('frogbot:toastCouldNotAdd', { object }),
        object,
        retry: () => void duplicate(),
      });

      return;
    }

    const copyId = copy.id;

    panel.notify({ doc: copy, operation: 'create', type: 'saved' });
    panel.switchTo(copyId);

    if (!deleteMode) return;

    undo.offer({
      changes: [
        undo.remove({
          collectionSlug,
          id: copyId,
          onReverted: () => {
            panel.notify({ id: copyId, type: 'deleted' });
            panel.guard(() => panel.switchTo(original, { from: copyId }), { record: copyId });
          },
          trash: deleteMode === 'trash',
        }),
      ],
      kind: 'duplicated',
      label: undoLabel('duplicated'),
      view: `panel:${collectionSlug}`,
    });
  };

  const markDone = (done: boolean) => {
    completed.current = done;
    setCompleting('pending');
  };

  return { completing: completing !== 'idle', copyLink, deleteMode, duplicate, markDone, trash };
}
