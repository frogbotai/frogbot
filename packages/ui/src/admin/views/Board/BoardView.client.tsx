'use client';

import { useConfig, useListQuery, useTableColumns, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { OptionColor } from 'frogbot';
import type { PopulateType } from 'payload';
import { type ComponentType, useMemo, useRef } from 'react';

import { Board, type BoardColumnState } from '../../../board/Board.js';
import { BoardAddButton } from '../../../board/InlineAddCard.js';
import { resolveEventColor } from '../../fields/optionColor.js';
import { RelationshipProvider } from '../../fields/RelationshipCell/provider.client.js';
import { CardProvider } from '../cards/blocks/CardContext.client.js';
import { resolveCardDates } from '../cards/blocks/cardFields.js';
import { type CardThumbnail, hasCardImage } from '../cards/thumbnail.js';
import { getPath, setPath } from '../cells.js';
import type { DeleteAccess } from '../deleteAccess.js';
import { adjustGroupCount, getGroupValueKey } from '../groups/keys.js';
import type { ResolvedGroup } from '../groups/resolve.js';
import { useNotify, useTranslate } from '../notify.js';
import { useOverlaidRows } from '../panel/panelOverlay.client.js';
import { useRecordPanelEvents } from '../panel/recordPanelContext.client.js';
import { getViewCardColumns } from '../preferences.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { useSavedDoc } from '../records/savedDoc.js';
import { useSaveRecord } from '../records/saveRecord.js';
import { useViewStates } from '../states/useViewStates.js';
import { ViewError } from '../states/ViewStates.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { BoardDocumentCard, type BoardRow } from './BoardDocumentCard.js';
import { ColumnTotalsProvider } from './ColumnTotals.client.js';
import type { BoardInlineAdd } from './inlineAdd.js';
import { findNearColumns, useNearColumns } from './nearColumns.js';
import { boardSortLabel, groupLabels } from './newCard.js';
import { useBoardAdd } from './useBoardAdd.js';
import { useBoardColumnState } from './useBoardColumnState.js';
import { useBoardRecords } from './useBoardRecords.js';
import { useBoardRequest } from './useBoardRequest.js';
import { useBoardTotals } from './useBoardTotals.js';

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
  /**
   * How Undo removes a new card: `trash` moves it to the trash, `permanent` deletes it. Absent when
   * the user may do neither, so an add offers no Undo.
   */
  deleteMode: DeleteAccess['mode'];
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
  canToggleDone: boolean;
  canUpdate: boolean;
  inlineAdd: BoardInlineAdd;
  viewSlug: string;
};

const SMALL_BOARD = 20;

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

  const view = useRef<HTMLDivElement>(null);
  const totals = useBoardTotals({
    api: config.routes.api,
    collectionSlug: props.collectionSlug,
    groupBy: props.groupBy,
  });

  const records = useBoardRecords({
    collectionSlug: props.collectionSlug,
    columns: props.columns,
    filter: props.filter,
    groupBy: props.groupBy,
    limit: props.limit,
    near: () =>
      props.columns.length > SMALL_BOARD
        ? findNearColumns(view.current)
        : props.columns.map(({ key }) => key),
    onLiveChange: () => void refreshTotals().catch(() => undefined),
    onLoad: (where) => void totals.refresh({ where }).catch(() => undefined),
    populate: props.populate,
    searchIndex: props.searchIndex,
    totals: totals.stale ? undefined : totals.totals,
  });

  const { fetchColumn } = records;
  const rows = useOverlaidRows(props.collectionSlug, records.rows);
  const savedDoc = useSavedDoc({ collectionSlug: props.collectionSlug, populate: props.populate });
  const saveRecord = useSaveRecord();
  const notify = useNotify();
  const labels = useRecordLabels();
  const undo = useUndoableChange();
  const { i18n } = useTranslation();
  const t = useTranslate();
  const { groupLabel, noValueLabel } = groupLabels(collectionConfig.fields, props.groupBy, i18n);

  const sortLabel = isManual
    ? undefined
    : boardSortLabel(collectionConfig.fields, query.sort, i18n);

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

  useNearColumns(view, records.openColumns, [boardColumns, props.columns, states.covering]);

  const groupKey = (row: BoardRow) => getGroupValueKey(getPath(row, props.groupBy));

  const reportError = (error: unknown) =>
    notify.error(error, { object: labels(props.collectionSlug).singular });

  const { findPlace, reorder, request } = useBoardRequest({
    api: config.routes.api,
    collectionSlug: props.collectionSlug,
    onError: reportError,
    orderField: props.orderField,
  });

  const columnLabel = (key: string | null) =>
    props.columns.find((column) => column.key === (key ?? ''))?.label ?? noValueLabel;

  const titleOf = (row: BoardRow) =>
    formatDocTitle({ collectionConfig, data: row, dateFormat: config.admin.dateFormat, i18n });

  const moving = useRef(0);
  const placing = useRef<Promise<void>>(undefined);

  const refreshTotals = async (): Promise<void> => {
    if (moving.current === 0) await totals.refresh();
  };

  const refreshAndThrow = (error: unknown): never => {
    void refreshTotals().catch(() => undefined);
    throw error;
  };

  const findFirst = (key: string, exceptId: number | string) =>
    records.findFirst(key, exceptId).catch((error: unknown) => {
      reportError(error);
      throw error;
    });

  const inTurn = async (run: (earlier?: Promise<void>) => Promise<void>): Promise<void> => {
    const placed = run(placing.current);
    const settled = placed.catch(() => undefined);

    placing.current = settled;

    void settled.then(() => {
      if (placing.current === settled) placing.current = undefined;
    });

    return placed;
  };

  const move = async (change: {
    after?: BoardRow;
    before?: BoardRow;
    from: string | null;
    row: BoardRow;
    to: string | null;
  }): Promise<void> => {
    const { after, before, from, row, to } = change;
    const source = rows.filter((item) => (groupKey(item) || null) === from);
    const index = source.findIndex((item) => item.id === row.id);
    const [previous, next] = [source[index - 1], source[index + 1]];

    await inTurn(async (earlier) => {
      if (from !== to) {
        const value = props.columns.find((column) => column.key === to)?.value ?? null;

        totals.adjust(from ?? '', -1, row);
        totals.adjust(to ?? '', 1, row);
        moving.current += 1;

        const doc = await saveRecord({
          collectionSlug: props.collectionSlug,
          depth: 1,
          extraQuery: { populate: props.populate },
          id: row.id,
          patch: setPath(props.groupBy, value),
          retry: () => void move(change).catch(() => undefined),
        })
          .finally(() => {
            moving.current -= 1;
          })
          .catch(refreshAndThrow);

        records.upsertRow(doc);
      }

      let target = before ?? after;

      if (isManual && earlier) {
        await earlier;
        if (target) target = await findPlace(target).catch(refreshAndThrow);
      }

      if (isManual && from !== to) {
        target ??= await findFirst(to ?? '', row.id).catch(refreshAndThrow);
      }

      if (isManual && target) await reorder(row, target, Boolean(before)).catch(refreshAndThrow);
    });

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
            records.upsertRow(doc);

            const anchor = previous ?? next;

            if (isManual && anchor) {
              const fresh = (await request(
                `/${props.collectionSlug}/${anchor.id}?depth=0&select[${props.orderField}]=true`,
                { method: 'GET' },
                false,
              ).catch(() => undefined)) as BoardRow | undefined;

              if (fresh) await reorder(doc, fresh, Boolean(previous));
            }

            await Promise.all([
              records.refetchColumns([from ?? '', to ?? ''], row.id),
              refreshTotals().catch(() => undefined),
            ]);
          },
          save: { depth: 1, extraQuery: { populate: props.populate } },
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

  const adding = useBoardAdd({
    board: props,
    findFirst,
    isManual,
    records,
    refreshTotals,
    reorder,
    request,
    rows,
    totals,
  });

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    if (event.type === 'deleted') {
      records.removeRow(event.id);
      void refreshTotals().catch(() => undefined);

      return;
    }

    const { doc } = event;
    const previous = records.rows.find((row) => String(row.id) === String(doc.id));

    if (event.operation !== 'create' && !previous) {
      void records.refetchColumns([groupKey(doc)], doc.id);
    } else {
      void savedDoc(doc, previous, records.upsertRow);
    }

    if (event.operation === 'create') adding.formSaved();

    void refreshTotals().catch(() => undefined);
  });

  const renderCard = (row: BoardRow, disabled = !props.canUpdate) => (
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

  return (
    <RelationshipProvider>
      <CardProvider
        canToggleDone={props.canToggleDone}
        collectionSlug={props.collectionSlug}
        dates={cardDates}
        groupBy={props.groupBy}
        onSave={(doc) => {
          records.upsertRow(doc);
          void refreshTotals().catch(() => undefined);
        }}
        populate={props.populate}
      >
        <ColumnTotalsProvider value={{ register: totals.register, values: totals.values }}>
          <div className="collection-board" ref={view}>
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
                onAdd={props.canCreate ? (key) => adding.add(key, 'top') : undefined}
                onColumnStateChange={setBoardColumns}
                renderColumnEnd={({ key }) => adding.renderDrafts(key, 'bottom')}
                renderColumnStart={({ key }) => [
                  ...rows
                    .filter((row) => adding.savedAbove(key).includes(row.id))
                    .map((row) => renderCard(row, true)),
                  ...adding.renderDrafts(key, 'top'),
                ]}
                renderColumnFooter={
                  props.canCreate
                    ? (column) => (
                        <BoardAddButton
                          label={column.label}
                          onClick={() => adding.add(column.key)}
                        />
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
                  adding.savedAboveIds.size
                    ? rows.filter((row) => !adding.savedAboveIds.has(String(row.id)))
                    : rows
                }
                uncategorizedLabel={noValueLabel}
                totals={
                  totals.totals &&
                  Object.entries(adding.pending).reduce(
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
