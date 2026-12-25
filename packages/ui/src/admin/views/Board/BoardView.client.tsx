'use client';

import { useConfig, useListQuery, useTableColumns, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { OptionColor } from 'frogbot';
import type { PopulateType } from 'payload';
import { type ComponentType, useEffect, useMemo, useRef } from 'react';

import { Board, type BoardColumnState } from '../../../board/Board.js';
import { BoardAddButton, InlineAddCard } from '../../../board/InlineAddCard.js';
import { isEmptyValue } from '../../fields/kind.js';
import { RelationshipProvider } from '../../fields/RelationshipCell/provider.client.js';
import { resolveEventColor } from '../Calendar/data.js';
import { CardProvider } from '../cards/blocks/CardContext.client.js';
import { resolveCardDates } from '../cards/blocks/cardFields.js';
import { type CardThumbnail, hasCardImage } from '../cards/thumbnail.js';
import { appendQuery, getPath, setPath } from '../cells.js';
import { adjustGroupCount, getGroupValueKey } from '../groups/keys.js';
import type { ResolvedGroup } from '../groups/resolve.js';
import { sentence, useNotify, useTranslate } from '../notify.js';
import { useOverlaidRows } from '../panel/panelOverlay.client.js';
import { useRecordPanel, useRecordPanelEvents } from '../panel/RecordPanelProvider.client.js';
import { getViewCardColumns } from '../preferences.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { useSavedDoc } from '../records/savedDoc.js';
import { useSaveRecord } from '../records/saveRecord.js';
import { useViewStates } from '../states/useViewStates.js';
import { ViewError } from '../states/ViewStates.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { BoardDocumentCard, type BoardRow } from './BoardDocumentCard.js';
import { ColumnTotalsProvider } from './ColumnTotals.client.js';
import { placeAfter } from './data.js';
import type { BoardInlineAdd } from './inlineAdd.js';
import { buildInlinePickers } from './inlinePickers.client.js';
import {
  boardSortLabel,
  groupLabels,
  newCardData,
  pinnedCardValues,
  planNewCard,
} from './newCard.js';
import { useBoardColumnState } from './useBoardColumnState.js';
import { useBoardRecords } from './useBoardRecords.js';
import { useBoardRequest } from './useBoardRequest.js';
import { useBoardTotals } from './useBoardTotals.js';
import { type BoardDraft, useInlineAdd } from './useInlineAdd.js';

type Row = BoardRow;

/** Props a board's `components.Card` receives. It draws the card's body; the board draws the card. */
export type BoardCardProps = { disabled: boolean; row: BoardRow };

/** Props a board's `components.ColumnHeader` receives. */
export type BoardColumnHeaderProps = { column: ResolvedGroup; count: number };

const TITLE_CARD_HEIGHT = 76;
const META_CARD_HEIGHT = 96;
const CARD_IMAGE_HEIGHT = 120;

export type BoardViewClientProps = {
  Card?: ComponentType<BoardCardProps>;
  ColumnHeader?: ComponentType<BoardColumnHeaderProps>;
  collectionSlug: string;
  /** A select or radio field whose option color marks each card's left edge. */
  color?: string;
  columnState: BoardColumnState;
  columns: ResolvedGroup[];
  filter?: Record<string, unknown>;
  groupBy: string;
  limit: number;
  optionColors?: Record<string, OptionColor>;
  orderField: string;
  /** Payload's `populate` for the card image's upload field. */
  populate?: PopulateType;
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
  thumbnail: CardThumbnail;
  canCreate: boolean;
  /** The user may delete records permanently; with neither this nor `canTrash`, an add offers no Undo. */
  canDelete: boolean;
  /** The user may move records to the trash, so Undo of an add trashes the card instead of deleting it. */
  canTrash: boolean;
  canToggleDone: boolean;
  canUpdate: boolean;
  inlineAdd: BoardInlineAdd;
  viewSlug: string;
};

export function BoardViewClient(props: BoardViewClientProps) {
  const Card = props.Card;
  const ColumnHeader = props.ColumnHeader;
  const { query } = useListQuery();
  const isManual = query.sort === props.orderField;
  const { config, getEntityConfig } = useConfig();
  const { columns: columnState } = useTableColumns();
  const collectionConfig = getEntityConfig({
    collectionSlug: props.collectionSlug,
  });

  const useAsTitle = collectionConfig.admin?.useAsTitle;
  const cardColumns = useMemo(
    () => getViewCardColumns(columnState, useAsTitle),
    [columnState, useAsTitle],
  );

  const cardDates = useMemo(
    () =>
      resolveCardDates(
        collectionConfig.fields,
        cardColumns.map(({ accessor }) => accessor),
      ),
    [cardColumns, collectionConfig.fields],
  );

  const cardHeight =
    (cardColumns.some(({ accessor }) => accessor !== props.groupBy)
      ? META_CARD_HEIGHT
      : TITLE_CARD_HEIGHT) + (hasCardImage(props.thumbnail) ? CARD_IMAGE_HEIGHT : 0);

  const records = useBoardRecords({
    collectionSlug: props.collectionSlug,
    columns: props.columns,
    filter: props.filter,
    groupBy: props.groupBy,
    limit: props.limit,
    onLiveChange: () => void refreshTotals().catch(() => undefined),
    onLoad: (where) => void totals.refresh({ where }).catch(() => undefined),
    populate: props.populate,
    searchIndex: props.searchIndex,
  });

  const { fetchColumn, setRows } = records;
  const rows = useOverlaidRows(props.collectionSlug, records.rows);
  const savedDoc = useSavedDoc({ collectionSlug: props.collectionSlug, populate: props.populate });
  const latestRows = useRef(rows);

  useEffect(() => {
    latestRows.current = rows;
  });

  const saveRecord = useSaveRecord();
  const notify = useNotify();
  const labels = useRecordLabels();
  const undo = useUndoableChange();
  const { i18n } = useTranslation();
  const t = useTranslate();
  const totals = useBoardTotals({
    api: config.routes.api,
    collectionSlug: props.collectionSlug,
    groupBy: props.groupBy,
  });

  const { groupLabel, noValueLabel } = groupLabels(collectionConfig.fields, props.groupBy, i18n);

  const sortLabel = isManual
    ? undefined
    : boardSortLabel(collectionConfig.fields, query.sort, i18n);

  const panel = useRecordPanel();
  const states = useViewStates({
    collectionConfig,
    isEmpty: records.isEmpty,
    records,
    variant: 'block',
  });

  const [boardColumns, setBoardColumns, expandColumn] = useBoardColumnState({
    collectionSlug: props.collectionSlug,
    initial: props.columnState,
    viewSlug: props.viewSlug,
  });

  const groupKey = (row: Row) => getGroupValueKey(getPath(row, props.groupBy));

  const { reorder, request } = useBoardRequest({
    api: config.routes.api,
    collectionSlug: props.collectionSlug,
    onError: (error) => notify.error(error, { object: labels(props.collectionSlug).singular }),
    orderField: props.orderField,
  });

  const columnLabel = (key: string | null) =>
    props.columns.find((column) => column.key === (key ?? ''))?.label ?? noValueLabel;

  const titleOf = (row: Row) =>
    formatDocTitle({ collectionConfig, data: row, dateFormat: config.admin.dateFormat, i18n });

  const moving = useRef(0);

  const refreshTotals = async (): Promise<void> => {
    if (moving.current === 0) await totals.refresh();
  };

  const refreshAndThrow = (error: unknown): never => {
    void refreshTotals().catch(() => undefined);
    throw error;
  };

  const move = async (change: {
    after?: Row;
    before?: Row;
    from: string | null;
    row: Row;
    to: string | null;
  }): Promise<void> => {
    const { after, before, from, row, to } = change;
    const source = rows.filter((item) => (groupKey(item) || null) === from);
    const index = source.findIndex((item) => item.id === row.id);
    const [previous, next] = [source[index - 1], source[index + 1]];

    if (from !== to) {
      const value = props.columns.find((column) => column.key === to)?.value ?? null;

      totals.adjust(from ?? '', -1, row);
      totals.adjust(to ?? '', 1, row);
      moving.current += 1;

      const doc = await saveRecord({
        collectionSlug: props.collectionSlug,
        depth: 1,
        id: row.id,
        patch: setPath(props.groupBy, value),
        populate: props.populate,
        retry: () => void move(change).catch(() => undefined),
      })
        .finally(() => {
          moving.current -= 1;
        })
        .catch(refreshAndThrow);

      upsertRow(doc);
    }

    const target = before ?? after;
    if (isManual && target) await reorder(row, target, Boolean(before)).catch(refreshAndThrow);

    await Promise.all([
      records.refetchColumns(isManual ? [to ?? ''] : [from ?? '', to ?? ''], row.id),
      ...(from === to ? [] : [refreshTotals().catch(() => undefined)]),
    ]);

    undo.offer({
      changes: [
        undo.record({
          before: from === to ? {} : setPath(props.groupBy, getPath(row, props.groupBy) ?? null),
          collectionSlug: props.collectionSlug,
          id: row.id,
          onReverted: async (doc) => {
            upsertRow(doc);

            const anchor = previous ?? next;

            if (isManual && anchor) {
              const fresh = (await request(
                `/${props.collectionSlug}/${anchor.id}?depth=0&select[${props.orderField}]=true`,
                { method: 'GET' },
                false,
              ).catch(() => undefined)) as Row | undefined;

              if (fresh) await reorder(doc, fresh, Boolean(previous));
            }

            await Promise.all([
              records.refetchColumns([from ?? '', to ?? ''], row.id),
              refreshTotals().catch(() => undefined),
            ]);
          },
          save: { depth: 1, populate: props.populate },
        }),
      ],
      ...(from !== to && boardColumns.collapsed.includes(to ?? '')
        ? { extra: { label: 'Show', run: () => expandColumn(to ?? '') } }
        : {}),
      kind: 'moved',
      label: (count) =>
        count > 1
          ? t('frogbot:toastMovedMany', { count, objects: labels(props.collectionSlug).plural })
          : t('frogbot:toastMoved', { target: columnLabel(to), title: titleOf(row) }),
      view: `board:${props.collectionSlug}`,
    });
  };

  const upsertRow = (doc: Row) => {
    setRows((current) =>
      current.some((row) => row.id === doc.id)
        ? current.map((row) => (row.id === doc.id ? doc : row))
        : [...current, doc],
    );
  };

  const removeRow = (id: number | string) => {
    setRows((current) => current.filter((row) => String(row.id) !== String(id)));
    void refreshTotals().catch(() => undefined);
  };

  const cardData = (key: string, values: Record<string, unknown>, title?: string) =>
    newCardData({
      groupBy: props.groupBy,
      pinned,
      title,
      titleField: useAsTitle ?? 'id',
      value: props.columns.find((column) => column.key === key)?.value,
      values,
    });

  const pinned = useMemo(() => {
    const { [props.groupBy]: _column, ...values } = pinnedCardValues(collectionConfig.fields, [
      props.filter,
      query.where,
    ]);

    return values;
  }, [collectionConfig.fields, props.filter, props.groupBy, query.where]);

  const plan = planNewCard(props.inlineAdd, pinned);

  const inline = useInlineAdd({
    create: async ({ columnKey, title, values }) => {
      const params = new URLSearchParams({ depth: '1' });

      appendQuery(params, 'populate', props.populate);
      const result = await request(
        `/${props.collectionSlug}?${params}`,
        {
          body: JSON.stringify(cardData(columnKey, values, title)),
          method: 'POST',
        },
        false,
      );

      return result.doc as Row;
    },
    isReady: (draft) => plan.pickers.every((path) => !isEmptyValue(draft.values[path])),
    keepSavedAbove: isManual,
    onCreated: async (doc, draft, after) => {
      const top = draft.position === 'top';
      const previous = latestRows.current.find((row) => after !== undefined && row.id === after);

      const target =
        previous ??
        latestRows.current.find(
          (row) => (groupKey(row) || '') === draft.columnKey && row.id !== doc.id,
        );

      if (top) setRows((current) => placeAfter(current, doc, previous?.id));
      else upsertRow(doc);

      totals.adjust(draft.columnKey, 1, doc);
      offerRemove(doc);

      if (top && isManual && target) await reorder(doc, target, !!previous).catch(() => undefined);

      if (top && (!isManual || target)) await records.refetchColumns([draft.columnKey], doc.id);

      void refreshTotals().catch(() => undefined);
    },
  });

  const offerRemove = (doc: Row) => {
    if (!props.canTrash && !props.canDelete) return;

    undo.offer({
      changes: [
        undo.remove({
          collectionSlug: props.collectionSlug,
          id: doc.id,
          onReverted: () => removeRow(doc.id),
          trash: props.canTrash,
        }),
      ],
      kind: 'added',
      label: (count) => {
        const { plural, singular } = labels(props.collectionSlug);

        return count > 1
          ? t('frogbot:toastAddedMany', { count, objects: plural })
          : sentence(t('frogbot:toastAdded', { object: singular }));
      },
      view: `board:${props.collectionSlug}`,
    });
  };

  const pendingDraft = useRef<string | undefined>(undefined);

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    if (event.type === 'deleted') {
      removeRow(event.id);

      return;
    }

    const { doc } = event;
    const previous = records.rows.find((row) => String(row.id) === String(doc.id));

    if (event.operation !== 'create' && !previous) {
      void records.refetchColumns([groupKey(doc)], doc.id);
    } else {
      void savedDoc(doc, previous, upsertRow);
    }

    if (event.operation === 'create' && pendingDraft.current) {
      inline.remove(pendingDraft.current);
      pendingDraft.current = undefined;
    }

    void refreshTotals().catch(() => undefined);
  });

  const openForm = (key: string, draft?: BoardDraft) => {
    pendingDraft.current = draft?.id;
    panel.create(cardData(key, draft?.values ?? {}, draft?.title));
  };

  const add = (key: string, position: 'bottom' | 'top' = 'bottom') => {
    if (plan.inline && !(key === '' && props.inlineAdd.groupRequired)) inline.open(key, position);
    else openForm(key);
  };

  const savedAbove = new Set(
    inline.drafts.flatMap(({ columnKey }) => inline.savedAbove(columnKey)).map(String),
  );

  const renderCard = (row: Row, disabled = !props.canUpdate) => (
    <BoardDocumentCard
      cardColumns={cardColumns}
      collectionConfig={collectionConfig}
      columnLabel={columnLabel(groupKey(row) || null)}
      disabled={disabled}
      edge={
        props.color
          ? resolveEventColor({
              optionColors: props.optionColors,
              value: getPath(row, props.color),
            })
          : undefined
      }
      key={String(row.id)}
      row={row}
      thumbnail={props.thumbnail}
    >
      {Card ? <Card disabled={disabled} row={row} /> : undefined}
    </BoardDocumentCard>
  );

  const renderDrafts = (key: string, position: 'bottom' | 'top') => {
    const ids = position === 'top' ? inline.savedAbove(key) : [];

    return [
      ...rows.filter((row) => ids.includes(row.id)).map((row) => renderCard(row, true)),
      ...inline.drafts
        .filter((draft) => draft.columnKey === key && draft.position === position)
        .map((draft) => (
          <InlineAddCard
            error={draft.error}
            key={draft.id}
            onCancel={() => inline.remove(draft.id)}
            onChange={(title) => inline.change(draft.id, title)}
            onOpenForm={() => openForm(draft.columnKey, draft)}
            onSubmit={(next) => inline.submit(draft.id, next)}
            pickers={buildInlinePickers({
              fields: collectionConfig.fields,
              i18n,
              onChange: (path, value) => inline.setValue(draft.id, path, value),
              paths: plan.pickers,
              values: draft.values,
            })}
            saving={draft.saving}
            tried={draft.tried}
            value={draft.title}
          />
        )),
    ];
  };

  return (
    <RelationshipProvider>
      <CardProvider
        canToggleDone={props.canToggleDone}
        collectionSlug={props.collectionSlug}
        dates={cardDates}
        groupBy={props.groupBy}
        onSave={(doc) => {
          upsertRow(doc);
          void refreshTotals().catch(() => undefined);
        }}
        populate={props.populate}
      >
        <ColumnTotalsProvider value={{ register: totals.register, values: totals.values }}>
          <div className="collection-board">
            {states.status}
            {states.overlay}
            {states.covering ? null : (
              <Board
                allowReorder={isManual}
                blocked={
                  props.inlineAdd.groupRequired ? { '': `${groupLabel} is required` } : undefined
                }
                columnState={boardColumns}
                columnStatus={records.columnStatus(states.loading)}
                columns={props.columns}
                estimateSize={cardHeight}
                getId={(row) => String(row.id)}
                groupBy={(row) => groupKey(row) || null}
                hasMore={Object.fromEntries(
                  Object.entries(records.data?.columns ?? {}).map(([key, { hasMore }]) => [
                    key,
                    hasMore,
                  ]),
                )}
                onAdd={props.canCreate ? (key) => add(key, 'top') : undefined}
                onColumnStateChange={setBoardColumns}
                renderColumnEnd={({ key }) => renderDrafts(key, 'bottom')}
                renderColumnStart={({ key }) => renderDrafts(key, 'top')}
                renderColumnFooter={
                  props.canCreate
                    ? (column) => (
                        <BoardAddButton label={column.label} onClick={() => add(column.key)} />
                      )
                    : undefined
                }
                renderColumnHeader={
                  ColumnHeader
                    ? (column, count) => (
                        <ColumnHeader
                          column={{
                            ...column,
                            value: props.columns.find(({ key }) => key === column.key)?.value,
                          }}
                          count={count}
                        />
                      )
                    : undefined
                }
                onMove={move}
                onReachEnd={(key) =>
                  void fetchColumn(key, (records.data?.columns[key]?.page ?? 1) + 1).catch(
                    () => undefined,
                  )
                }
                renderCard={(row) => renderCard(row)}
                renderColumnError={({ key }) => (
                  <ViewError
                    error={records.data?.columns[key]?.error}
                    onRetry={() => void fetchColumn(key, 1).catch(() => undefined)}
                    plural="cards"
                  />
                )}
                sortLabel={sortLabel}
                rows={
                  savedAbove.size ? rows.filter((row) => !savedAbove.has(String(row.id))) : rows
                }
                uncategorizedLabel={noValueLabel}
                totals={
                  totals.totals &&
                  Object.entries(inline.pending).reduce(
                    (current, [key, delta]) => adjustGroupCount(current, key, delta),
                    totals.totals,
                  )
                }
              />
            )}
          </div>
        </ColumnTotalsProvider>
      </CardProvider>
    </RelationshipProvider>
  );
}
