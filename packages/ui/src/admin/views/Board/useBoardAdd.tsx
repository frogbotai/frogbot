'use client';

import { useConfig, useListQuery } from '@payloadcms/ui';
import { useEffect, useMemo, useRef } from 'react';

import { isEmptyValue } from '../../fields/kind.js';
import { appendQuery, getPath } from '../cells.js';
import { getGroupValueKey } from '../groups/keys.js';
import { sentence, useTranslate } from '../notify.js';
import { useRecordPanel } from '../panel/recordPanelContext.client.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import type { BoardRow } from './BoardDocumentCard.js';
import type { BoardViewClientProps } from './BoardView.client.js';
import { placeAfter } from './data.js';
import { DraftCard } from './DraftCard.client.js';
import { newCardData, pinnedCardValues, planNewCard } from './newCard.js';
import type { BoardRecordsResult } from './useBoardRecords.js';
import type { useBoardRequest } from './useBoardRequest.js';
import type { useBoardTotals } from './useBoardTotals.js';
import { type BoardDraft, useInlineAdd } from './useInlineAdd.js';

export type UseBoardAddProps = Omit<ReturnType<typeof useBoardRequest>, 'findPlace'> & {
  board: BoardViewClientProps;
  /** A column's first card other than `exceptId`. A failure is already reported. */
  findFirst: BoardRecordsResult['findFirst'];
  /** The board is in its manual order, so a new card gets a place in it. */
  isManual: boolean;
  records: BoardRecordsResult;
  refreshTotals: () => Promise<void>;
  /** The cards on screen. */
  rows: BoardRow[];
  totals: ReturnType<typeof useBoardTotals>;
};

/**
 * Everything behind the board's "+ Add": the cards being typed into the columns, creating and
 * placing each one, its Undo, and the create form when the current filter leaves a required field
 * the card can't ask for.
 */
export function useBoardAdd({
  board,
  findFirst,
  isManual,
  records,
  refreshTotals,
  reorder,
  request,
  rows,
  totals,
}: UseBoardAddProps) {
  const { collectionSlug, deleteMode, filter, groupBy, inlineAdd, populate } = board;
  const { getEntityConfig } = useConfig();
  const { query } = useListQuery();
  const t = useTranslate();
  const labels = useRecordLabels();
  const panel = useRecordPanel();
  const undo = useUndoableChange();
  const { admin, fields } = getEntityConfig({ collectionSlug });
  const pendingDraft = useRef<string | undefined>(undefined);
  const latestRows = useRef(rows);

  useEffect(() => {
    latestRows.current = rows;
  });

  const pinned = useMemo(() => {
    const { [groupBy]: _column, ...values } = pinnedCardValues(fields, [filter, query.where]);

    return values;
  }, [fields, filter, groupBy, query.where]);

  const plan = planNewCard(inlineAdd, pinned);

  const cardData = (key: string, picks: BoardDraft['picks'], title?: string) =>
    newCardData({
      groupBy,
      picks,
      pinned,
      title,
      titleField: admin?.useAsTitle ?? 'id',
      value: board.columns.find((column) => column.key === key)?.value,
    });

  const offerRemove = (doc: BoardRow) => {
    if (!deleteMode) return;

    undo.offer({
      changes: [
        undo.remove({
          collectionSlug,
          id: doc.id,
          onReverted: () => {
            records.removeRow(doc.id);
            void refreshTotals().catch(() => undefined);
          },
          trash: deleteMode === 'trash',
        }),
      ],
      kind: 'added',
      label: (count) => {
        const { plural, singular } = labels(collectionSlug);

        return count > 1
          ? t('frogbot:toastAddedMany', { count, objects: plural })
          : sentence(t('frogbot:toastAdded', { object: singular }));
      },
      view: `board:${collectionSlug}`,
    });
  };

  const inline = useInlineAdd({
    create: async ({ columnKey, picks, title }) => {
      const params = new URLSearchParams({ depth: '1' });

      appendQuery(params, 'populate', populate);
      const result = await request(
        `/${collectionSlug}?${params}`,
        { body: JSON.stringify(cardData(columnKey, picks, title)), method: 'POST' },
        false,
      );

      return result.doc as BoardRow;
    },
    isReady: (draft) => plan.pickers.every((path) => !isEmptyValue(draft.picks[path]?.value)),
    keepSavedAbove: isManual,
    onCreated: async (doc, draft, after) => {
      const top = draft.position === 'top';
      const previous = latestRows.current.find((row) => after !== undefined && row.id === after);

      let target =
        previous ??
        latestRows.current.find(
          (row) => getGroupValueKey(getPath(row, groupBy)) === draft.columnKey && row.id !== doc.id,
        );

      if (top) records.setRows((current) => placeAfter(current, doc, previous?.id));
      else records.upsertRow(doc);

      totals.adjust(draft.columnKey, 1, doc);
      offerRemove(doc);

      if (top && isManual) {
        target ??= await findFirst(draft.columnKey, doc.id).catch(() => undefined);
      }

      if (top && isManual && target) await reorder(doc, target, !!previous).catch(() => undefined);

      if (top && (!isManual || target)) await records.refetchColumns([draft.columnKey], doc.id);

      void refreshTotals().catch(() => undefined);
    },
  });

  const openForm = (key: string, draft?: BoardDraft) => {
    pendingDraft.current = draft?.id;
    panel.create(cardData(key, draft?.picks ?? {}, draft?.title));
  };

  return {
    add: (key: string, position: 'bottom' | 'top' = 'bottom') => {
      if (plan.inline && !(key === '' && inlineAdd.groupRequired)) inline.open(key, position);
      else openForm(key);
    },
    formSaved: () => {
      if (!pendingDraft.current) return;

      inline.remove(pendingDraft.current);
      pendingDraft.current = undefined;
    },
    pending: inline.pending,
    renderDrafts: (key: string, position: 'bottom' | 'top') =>
      inline.drafts
        .filter((draft) => draft.columnKey === key && draft.position === position)
        .map((draft) => (
          <DraftCard
            draft={draft}
            fields={fields}
            inline={inline}
            key={draft.id}
            onOpenForm={() => openForm(draft.columnKey, draft)}
            pickers={plan.pickers}
          />
        )),
    savedAbove: inline.savedAbove,
    savedAboveIds: new Set(
      inline.drafts.flatMap(({ columnKey }) => inline.savedAbove(columnKey)).map(String),
    ),
  };
}
