'use client';

import { useConfig } from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { useCallback } from 'react';

import { serverMessage } from '../../utilities/serverMessage.js';
import { appendQuery } from '../cells.js';
import { useNotify } from '../notify.js';
import { useRecordLabels } from './recordLabels.js';
import { createSaveQueue, type SavePatch } from './saveQueue.js';
import { SaveRecordError } from './saveRecordError.js';

/** A record as a view holds it. */
export type SavedDoc = Record<string, unknown> & { id: number | string };

/** Every view save on the page goes through this one queue. */
export const pendingSaves = createSaveQueue<SavedDoc>();

const toasted = new WeakSet<object>();

/** How long in-app navigation waits for pending saves before it goes anyway. */
export const SAVE_NAVIGATION_WAIT = 2000;

let navigating = 0;

/** Whether in-app navigation is waiting for pending saves, so the page shows "Saving…". */
export function isNavigationWaiting(): boolean {
  return navigating > 0;
}

/**
 * Resolves once no save is pending, or after `timeout` ms, whichever comes first. In-app
 * navigation waits on it, so a change made just before a click still lands.
 */
export function settleSaves(timeout = SAVE_NAVIGATION_WAIT): Promise<void> {
  if (!pendingSaves.pending()) return Promise.resolve();

  navigating += 1;
  pendingSaves.notify();

  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      unsubscribe();
      navigating -= 1;
      pendingSaves.notify();
      resolve();
    };

    const timer = window.setTimeout(done, timeout);
    const unsubscribe = pendingSaves.subscribe(() => {
      if (!pendingSaves.pending()) done();
    });
  });
}

export type SaveRecordProps = {
  collectionSlug: string;
  /** How deep to fill in relationships on the document the save answers with. @default 0 */
  depth?: number;
  /** More of the query, such as `draft`, `locale` or, for a record in the trash, `trash`. */
  extraQuery?: Record<string, unknown>;
  id: number | string;
  patch: SavePatch;
  /** Runs the change again from the failure toast's Retry. Without it the toast has no Retry. */
  retry?: () => void;
};

async function readFailure(response: Response): Promise<SaveRecordError> {
  const body: unknown = await response.json().catch(() => ({}));

  return new SaveRecordError(serverMessage(body) ?? response.statusText, response.status, body);
}

/** Deletes one record for good; a refusal throws a `SaveRecordError`. */
export async function deleteRecord({
  api,
  collectionSlug,
  id,
}: {
  api: string;
  collectionSlug: string;
  id: number | string;
}): Promise<void> {
  const response = await fetch(
    formatAdminURL({ apiRoute: api, path: `/${collectionSlug}/${encodeURIComponent(String(id))}` }),
    { credentials: 'include', method: 'DELETE' },
  );

  if (!response.ok) throw await readFailure(response);
}

/**
 * Saves one record through the page's queue: a `PATCH` of only the changed paths. A failure only
 * rejects, for a caller that reports it its own way, such as an undo.
 */
export function useQueuedSave() {
  const { config } = useConfig();
  const api = config.routes.api;

  return useCallback(
    ({
      collectionSlug,
      depth = 0,
      extraQuery = {},
      id,
      patch,
    }: Omit<SaveRecordProps, 'retry'>): Promise<SavedDoc> => {
      const params = new URLSearchParams({ depth: String(depth) });

      Object.entries(extraQuery).forEach(([key, value]) => appendQuery(params, key, value));

      const send = async (body: SavePatch) => {
        const response = await fetch(
          formatAdminURL({
            apiRoute: api,
            path: `/${collectionSlug}/${encodeURIComponent(String(id))}?${params}`,
          }),
          {
            body: JSON.stringify(body),
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            method: 'PATCH',
          },
        );

        if (!response.ok) throw await readFailure(response);

        const result = (await response.json()) as { doc: SavedDoc };

        return result.doc;
      };

      return pendingSaves.save({
        key: `${collectionSlug}:${String(id)}`,
        patch,
        send,
        sentAs: `PATCH ?${params}`,
      });
    },
    [api],
  );
}

/**
 * Saves one record from a view: a `PATCH` of only the changed paths, through the page's
 * per-record queue, so a record never has two saves in flight and the latest change wins. Resolves
 * with the saved document, which the view applies, since hooks may change other fields. A failure
 * toasts the server's message, with Retry when the view passes one, and rejects so the view can
 * return the record to its last confirmed value.
 */
export function useSaveRecord() {
  const queuedSave = useQueuedSave();
  const notify = useNotify();
  const labels = useRecordLabels();

  return useCallback(
    async ({ retry, ...save }: SaveRecordProps): Promise<SavedDoc> => {
      try {
        return await queuedSave(save);
      } catch (error) {
        if (error instanceof Error && !toasted.has(error)) {
          toasted.add(error);
          notify.error(error, { object: labels(save.collectionSlug).singular, retry });
        }

        throw error;
      }
    },
    [labels, notify, queuedSave],
  );
}
