'use client';

import { SaveRecordError } from '../records/saveRecordError.js';
import type { BoardRow } from './BoardDocumentCard.js';
import { buildBoardReorderBody } from './data.js';

/**
 * The board's REST calls: `request` sends one and throws a `SaveRecordError` on failure, reported
 * through `onError` unless `report` is false; `reorder` moves a card before or after another in
 * the manual order, finishing the one-time order migration first when the server asks for it.
 */
export function useBoardRequest({
  api,
  collectionSlug,
  onError,
  orderField,
}: {
  api: string;
  collectionSlug: string;
  onError: (error: SaveRecordError) => void;
  orderField: string;
}) {
  const request = async (path: string, init: RequestInit, report = true) => {
    const response = await fetch(`${api}${path}`, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...init,
    });

    const result = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
      errors?: { message?: string }[];
    };

    if (!response.ok) {
      const message = String(
        result.errors?.[0]?.message ?? result.error ?? result.message ?? response.statusText,
      );

      const error = new SaveRecordError(message, response.status, result);

      if (report) onError(error);
      throw error;
    }

    return result;
  };

  const reorder = async (row: BoardRow, target: BoardRow, before: boolean): Promise<void> => {
    const body = buildBoardReorderBody({
      before,
      collectionSlug,
      orderField,
      rowId: row.id,
      target,
    });

    const result = await request('/reorder', { body: JSON.stringify(body), method: 'POST' });
    if (result.message !== 'initial migration') return;
    const fresh = (await request(
      `/${collectionSlug}/${target.id}?depth=0&select[${orderField}]=true`,
      { method: 'GET' },
    )) as BoardRow;

    if (fresh[orderField]) await reorder(row, fresh, before);
  };

  return { reorder, request };
}
