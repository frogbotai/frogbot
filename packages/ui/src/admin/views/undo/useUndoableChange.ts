'use client';

import { useConfig, useTranslation } from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { createElement, useCallback, useEffect, useMemo } from 'react';

import { createNotify, dismissToast, showUndoToast, type Translate } from '../notify.js';
import type { SavePatch } from '../records/saveQueue.js';
import {
  pendingSaves,
  type SavedDoc,
  type SaveRecordProps,
  useSaveRecord,
} from '../records/saveRecord.js';
import { SaveRecordError } from '../records/saveRecordError.js';
import { UndoToastAction } from './UndoToastAction.js';
import {
  createUndoToasts,
  type UndoChange,
  type UndoOffer,
  type UndoToasts,
  type UndoToastState,
} from './undoToasts.js';

/** An undo refused because someone changed the record after the change it would undo. */
export class UndoConflictError extends Error {
  constructor() {
    super('The record changed');
    this.name = 'UndoConflictError';
  }
}

let translate: Translate = (key) => key;
let toasts: UndoToasts | undefined;

function undoIdOf(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;

  return (
    target.closest('[data-sonner-toast]')?.querySelector<HTMLElement>('[data-undo-id]')?.dataset
      .undoId ?? undefined
  );
}

function render(state: UndoToastState) {
  showUndoToast({
    action: createElement(UndoToastAction, {
      labels: { undo: translate('frogbot:toastUndo'), undoing: translate('frogbot:toastUndoing') },
      onUndo: () => void undoToasts().undo(state.id),
      state,
    }),
    id: state.id,
    label: state.label,
  });
}

function undoToasts(): UndoToasts {
  if (toasts) return toasts;

  const created = createUndoToasts({
    dismiss: dismissToast,
    fail: (error, count, retry) => {
      const notify = createNotify(translate);

      if (error instanceof UndoConflictError) {
        notify.notice('frogbot:toastUndoConflict');

        return;
      }

      notify.error(
        translate(count > 1 ? 'frogbot:toastCouldNotUndoMany' : 'frogbot:toastCouldNotUndoOne', {
          count,
        }),
        { retry },
      );
    },
    render,
  });

  const hover = (event: PointerEvent, enter: boolean) => {
    const id = undoIdOf(event.target);

    if (!id || undoIdOf(event.relatedTarget) === id) return;
    if (enter) created.pause(id);
    else created.resume(id);
  };

  document.addEventListener('pointerover', (event) => hover(event, true));
  document.addEventListener('pointerout', (event) => hover(event, false));
  toasts = created;

  return created;
}

export type UndoRecordProps = {
  /** The paths to put back, with the values they had before the change. */
  before: SavePatch;
  collectionSlug: string;
  id: number | string;
  /** Runs with the saved document once the record is back. */
  onReverted?: (doc: SavedDoc) => Promise<void> | void;
  /** More of the save, such as `depth`, `populate` or `extraQuery`. */
  save?: Omit<SaveRecordProps, 'collectionSlug' | 'id' | 'patch' | 'quiet' | 'retry'>;
  /** The record's `updatedAt` after the change: Undo refuses when the record changed since. */
  since?: string;
};

export type UndoRemoveProps = {
  collectionSlug: string;
  id: number | string;
  /** Runs once the record is gone. */
  onReverted?: () => Promise<void> | void;
  /** Moves the record to trash instead of deleting it, for a collection with trash. */
  trash: boolean;
};

/**
 * Offers Undo after a change in a view. `offer` shows the change's toast in the page's one undo
 * queue (5 s, merged with live changes of the same kind on the same view, paused while hovered).
 * `record` builds one record's change whose Undo saves the captured `before` paths back through
 * the per-record save queue, so an early Undo waits behind the change's own save; a trashed
 * record's `before` is `{ deletedAt: null }` with `save: { extraQuery: { trash: true } }`.
 * `remove` builds the undo of a create or duplicate: the new record goes to trash where the
 * collection has trash, and is deleted otherwise. The ⌘Z binding
 * is parked with the keyboard engine; the toast's button is the way to undo.
 */
export function useUndoableChange() {
  const { config } = useConfig();
  const { i18n } = useTranslation();
  const saveRecord = useSaveRecord();
  const api = config.routes.api;

  useEffect(() => {
    translate = i18n.t as Translate;
  }, [i18n]);

  const offer = useCallback(
    (change: UndoOffer) => {
      translate = i18n.t as Translate;

      return undoToasts().push(change);
    },
    [i18n],
  );

  const record = useCallback(
    ({ before, collectionSlug, id, onReverted, save, since }: UndoRecordProps): UndoChange => ({
      before,
      key: `${collectionSlug}:${String(id)}`,
      revert: async (patch, changedAt) => {
        if (changedAt) {
          const response = await fetch(
            formatAdminURL({
              apiRoute: api,
              path: `/${collectionSlug}/${encodeURIComponent(String(id))}?depth=0&select[updatedAt]=true`,
            }),
            { credentials: 'include' },
          );

          const current = (await response.json().catch(() => ({}))) as { updatedAt?: string };

          if (response.ok && current.updatedAt && current.updatedAt !== changedAt) {
            throw new UndoConflictError();
          }
        }

        const doc = await saveRecord({
          ...save,
          collectionSlug,
          id,
          patch: patch as SavePatch,
          quiet: true,
        });

        await onReverted?.(doc);
      },
      since,
    }),
    [api, saveRecord],
  );

  const remove = useCallback(
    ({ collectionSlug, id, onReverted, trash }: UndoRemoveProps): UndoChange => {
      const key = `${collectionSlug}:${String(id)}`;

      return {
        before: null,
        key,
        revert: async () => {
          if (trash) {
            await saveRecord({
              collectionSlug,
              id,
              patch: { deletedAt: new Date().toISOString() },
              quiet: true,
            });
          } else {
            await pendingSaves.save({
              key,
              patch: {},
              send: async () => {
                const response = await fetch(
                  formatAdminURL({
                    apiRoute: api,
                    path: `/${collectionSlug}/${encodeURIComponent(String(id))}`,
                  }),
                  { credentials: 'include', method: 'DELETE' },
                );

                if (!response.ok) {
                  throw new SaveRecordError(
                    response.statusText,
                    response.status,
                    await response.json().catch(() => undefined),
                  );
                }

                return { id };
              },
            });
          }

          await onReverted?.();
        },
      };
    },
    [api, saveRecord],
  );

  return useMemo(() => ({ offer, record, remove }), [offer, record, remove]);
}
