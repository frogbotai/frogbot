'use client';

import { serverMessage } from '../../utilities/serverMessage.js';
import { SaveRecordError } from '../records/saveRecordError.js';
import type { BoardRow } from './BoardDocumentCard.js';
import { buildBoardReorderBody } from './data.js';

/**
 * The board's REST calls: `request` sends one and throws a `SaveRecordError` on failure, reported
 * through `onError` unless `report` is false; `findPlace` reads a card's place in the manual order
 * as the server has it now; `reorder` moves a card before or after another in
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

    const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok) {
      const error = new SaveRecordError(
        serverMessage(result) ?? response.statusText,
        response.status,
        result,
      );

      if (report) onError(error);
      throw error;
    }

    return result;
  };

  const findPlace = async (row: BoardRow) =>
    (await request(`/${collectionSlug}/${row.id}?depth=0&select[${orderField}]=true`, {
      method: 'GET',
    })) as BoardRow;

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
    const fresh = await findPlace(target);

    if (fresh[orderField]) await reorder(row, fresh, before);
  };

  return { findPlace, reorder, request };
}
