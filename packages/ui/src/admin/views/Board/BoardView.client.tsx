'use client';

import {
  RelationshipProvider,
  toast,
  useConfig,
  useListQuery,
  useTableColumns,
} from '@payloadcms/ui';
import type { PopulateType, Where } from 'payload';
import { type ComponentType, useEffect, useMemo, useRef, useState } from 'react';

import { Board, type BoardColumnState } from '../../../board/Board.js';
import { BoardAddButton, InlineAddCard } from '../../../board/InlineAddCard.js';
import type { CardThumbnail } from '../cards/thumbnail.js';
import { appendQuery, getPath, setPath } from '../cells.js';
import { adjustGroupCount, buildGroupWhere, getGroupValueKey } from '../groups/keys.js';
import type { ResolvedGroup } from '../groups/resolve.js';
import { useRecordPanel, useRecordPanelEvents } from '../panel/RecordPanelProvider.client.js';
import { getViewCardColumns } from '../preferences.js';
import { findRecords } from '../records/findRecords.js';
import { buildViewSearchWhere } from '../records/viewSearch.js';
import { BoardDocumentCard, type BoardRow } from './BoardDocumentCard.js';
import { buildBoardReorderBody } from './data.js';
import type { BoardInlineAdd } from './inlineAdd.js';
import { useBoardColumnState } from './useBoardColumnState.js';
import { useBoardTotals } from './useBoardTotals.js';
import { useInlineAdd } from './useInlineAdd.js';

type Row = BoardRow;

export type BoardViewClientProps = {
  Card?: ComponentType<{ disabled: boolean; row: Row }>;
  ColumnHeader?: ComponentType<{ column: ResolvedGroup; count: number }>;
  collectionSlug: string;
  columnState: BoardColumnState;
  columns: ResolvedGroup[];
  filter?: Record<string, unknown>;
  groupBy: string;
  limit: number;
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

  const [rows, setRows] = useState<Row[]>([]);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [hasMore, setHasMore] = useState<Record<string, boolean>>({});
  const searchText = String(query.search ?? '');
  const [search, setSearch] = useState<{ text: string; where?: Where }>({ text: '' });
  const clauses = [props.filter, query.where, search.where].filter(Boolean);
  const where = clauses.length > 1 ? { and: clauses } : clauses[0];

  useEffect(() => {
    if (!searchText.trim()) {
      setSearch((current) => (current.where ? { text: searchText } : current));

      return;
    }

    const controller = new AbortController();

    void buildViewSearchWhere({
      apiRoute: config.routes.api,
      collectionConfig,
      index: props.searchIndex,
      search: searchText,
      signal: controller.signal,
    }).then(
      (clause) => setSearch({ text: searchText, where: clause }),
      () => undefined,
    );

    return () => controller.abort();
  }, [collectionConfig, config.routes.api, props.searchIndex, searchText]);

  const searchReady = search.text.trim() === searchText.trim();
  const totals = useBoardTotals({
    api: config.routes.api,
    collectionSlug: props.collectionSlug,
    groupBy: props.groupBy,
    where,
  });

  const [boardColumns, setBoardColumns] = useBoardColumnState({
    collectionSlug: props.collectionSlug,
    initial: props.columnState,
    viewSlug: props.viewSlug,
  });

  const groupKey = (row: Row) => getGroupValueKey(getPath(row, props.groupBy));

  const loads = useRef(new AbortController());

  const fetchColumn = async (key: string, page: number, replace = false) => {
    const { signal } = loads.current;
    const value = props.columns.find((column) => column.key === key)?.value;
    const result = await findRecords<{ docs: Row[]; hasNextPage: boolean }>({
      api: config.routes.api,
      collectionSlug: props.collectionSlug,
      query: {
        depth: 1,
        limit: props.limit,
        page,
        populate: props.populate,
        sort: query.sort,
        where: buildGroupWhere(where, props.groupBy, value),
      },
      signal,
    }).catch((error: unknown) => {
      if (signal.aborted) return undefined;
      throw error;
    });

    if (!result || signal.aborted) return;

    setRows((current) =>
      replace
        ? [...current.filter((row) => groupKey(row) !== key), ...result.docs]
        : [...current, ...result.docs.filter((doc) => !current.some(({ id }) => id === doc.id))],
    );

    setPages((current) => ({ ...current, [key]: page }));
    setHasMore((current) => ({ ...current, [key]: result.hasNextPage }));
  };

  const loadBoard = () => {
    loads.current.abort();
    loads.current = new AbortController();
    setRows([]);

    void Promise.all([
      ...[...props.columns.map(({ key }) => key), ''].map((key) => fetchColumn(key, 1, true)),
      totals.refresh(),
    ]).catch((error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to load board'),
    );
  };

  const loadBoardRef = useRef(loadBoard);

  useEffect(() => {
    loadBoardRef.current = loadBoard;
  });

  useEffect(() => {
    if (searchReady) loadBoardRef.current();
  }, [query.sort, query.where, search, searchReady]);

  const request = async (path: string, init: RequestInit, notify = true) => {
    const response = await fetch(`${config.routes.api}${path}`, {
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

      if (notify) toast.error(message);
      throw new Error(message);
    }

    return result;
  };

  const reorder = async (row: Row, target: Row, before: boolean) => {
    const body = buildBoardReorderBody({
      before,
      collectionSlug: props.collectionSlug,
      orderField: props.orderField,
      rowId: row.id,
      target,
    });

    const result = await request('/reorder', { body: JSON.stringify(body), method: 'POST' });
    if (result.message !== 'initial migration') return;
    const fresh = (await request(
      `/${props.collectionSlug}/${target.id}?depth=0&select[${props.orderField}]=true`,
      { method: 'GET' },
    )) as Row;

    if (fresh[props.orderField]) await reorder(row, fresh, before);
  };

  const move = async ({
    after,
    before,
    from,
    row,
    to,
  }: {
    after?: Row;
    before?: Row;
    from: string | null;
    row: Row;
    to: string | null;
  }) => {
    if (from !== to) {
      const value = props.columns.find((column) => column.key === to)?.value ?? null;

      totals.adjust(from ?? '', -1);
      totals.adjust(to ?? '', 1);

      await request(`/${props.collectionSlug}/${row.id}`, {
        body: JSON.stringify(setPath(props.groupBy, value)),
        method: 'PATCH',
      }).catch((error: unknown) => {
        void totals.refresh();
        throw error;
      });
    }

    const target = before ?? after;
    if (isManual && target) await reorder(row, target, Boolean(before));

    await Promise.all([
      ...[...new Set([from ?? '', to ?? ''])].map((key) => fetchColumn(key, 1, true)),
      ...(from === to ? [] : [totals.refresh()]),
    ]);
  };

  const refreshRow = async (id: Row['id']) => {
    const params = new URLSearchParams({ depth: '1' });

    appendQuery(params, 'populate', props.populate);

    upsertRow(
      (await request(`/${props.collectionSlug}/${id}?${params}`, { method: 'GET' }, false)) as Row,
    );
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
    void totals.refresh();
  };

  const groupData = (key: string) => {
    const value = props.columns.find((column) => column.key === key)?.value;

    return value === undefined ? {} : setPath(props.groupBy, value);
  };

  const inline = useInlineAdd({
    create: async ({ columnKey, title }) => {
      const params = new URLSearchParams({ depth: '1' });

      appendQuery(params, 'populate', props.populate);
      const result = await request(
        `/${props.collectionSlug}?${params}`,
        {
          body: JSON.stringify({ ...groupData(columnKey), [useAsTitle ?? 'id']: title }),
          method: 'POST',
        },
        false,
      );

      return result.doc as Row;
    },
    onCreated: (doc, columnKey) => {
      upsertRow(doc);
      totals.adjust(columnKey, 1);
      void totals.refresh();
    },
  });

  const panel = useRecordPanel();
  const pendingDraft = useRef<string | undefined>(undefined);

  useRecordPanelEvents((event) => {
    if (event.type === 'deleted') {
      removeRow(event.id);

      return;
    }

    const { doc } = event;

    void refreshRow(doc.id).catch(() => upsertRow(doc));
    if (event.operation === 'create' && pendingDraft.current) {
      inline.remove(pendingDraft.current);
      pendingDraft.current = undefined;
    }

    void totals.refresh();
  });

  const openForm = (key: string, data: Record<string, unknown> = {}, draftId?: string) => {
    pendingDraft.current = draftId;
    panel.create({ ...data, ...groupData(key) });
  };

  const add = (key: string) => {
    if (props.inlineAdd.inline && !(key === '' && props.inlineAdd.groupRequired)) inline.open(key);
    else openForm(key);
  };

  return (
    <RelationshipProvider>
      <div className="collection-board">
        <Board
          allowReorder={isManual}
          columnState={boardColumns}
          columns={props.columns}
          getId={(row) => String(row.id)}
          groupBy={(row) => groupKey(row) || null}
          hasMore={hasMore}
          onColumnStateChange={setBoardColumns}
          renderColumnEnd={({ key }) =>
            inline.drafts
              .filter((draft) => draft.columnKey === key)
              .map((draft) => (
                <InlineAddCard
                  error={draft.error}
                  key={draft.id}
                  onCancel={() => inline.remove(draft.id)}
                  onChange={(title) => inline.change(draft.id, title)}
                  onOpenForm={() =>
                    openForm(draft.columnKey, { [useAsTitle ?? 'id']: draft.title }, draft.id)
                  }
                  onSubmit={(next) => inline.submit(draft.id, next)}
                  saving={draft.saving}
                  value={draft.title}
                />
              ))
          }
          renderColumnFooter={
            props.canCreate
              ? (column) => <BoardAddButton label={column.label} onClick={() => add(column.key)} />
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
          onReachEnd={(key) => void fetchColumn(key, (pages[key] ?? 1) + 1)}
          renderCard={(row) =>
            Card ? (
              <Card disabled={!props.canUpdate} row={row} />
            ) : (
              <BoardDocumentCard
                canToggleDone={props.canToggleDone}
                cardColumns={cardColumns}
                collectionConfig={collectionConfig}
                collectionSlug={props.collectionSlug}
                disabled={!props.canUpdate}
                onSave={(doc) => {
                  upsertRow(doc);
                  void totals.refresh();
                }}
                populate={props.populate}
                row={row}
                thumbnail={props.thumbnail}
              />
            )
          }
          rows={rows}
          totals={
            totals.totals &&
            Object.entries(inline.pending).reduce(
              (current, [key, delta]) => adjustGroupCount(current, key, delta),
              totals.totals,
            )
          }
        />
      </div>
    </RelationshipProvider>
  );
}
