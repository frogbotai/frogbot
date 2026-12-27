'use client';

import './GalleryView.css';

import { getTranslation } from '@payloadcms/translations';
import {
  CardGrid,
  PageControlsComponent,
  useConfig,
  useListQuery,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import type { PopulateType, SelectIncludeType } from 'payload';
import { type ComponentType, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { RelationshipProvider } from '../../fields/RelationshipCell/provider.client.js';
import { CardProvider } from '../cards/blocks/CardContext.client.js';
import type { CardRow } from '../cards/RecordCard.js';
import { getLoadedColumns } from '../cards/select.js';
import type { CardThumbnail } from '../cards/thumbnail.js';
import { useOverlaidRows } from '../panel/panelOverlay.client.js';
import { useRecordPanelEvents } from '../panel/recordPanelContext.client.js';
import { getViewCardColumns } from '../preferences.js';
import { findRecords } from '../records/findRecords.js';
import { useSavedDoc } from '../records/savedDoc.js';
import { useLiveRecords } from '../records/useLiveRecords.js';
import { useLiveRefresh } from '../records/useLiveRefresh.js';
import { buildViewSearchWhere } from '../records/viewSearch.js';
import { GalleryDocumentCard } from './GalleryDocumentCard.js';

export type GalleryViewClientProps = {
  Card?: ComponentType<{ row: CardRow }>;
  canToggleDone: boolean;
  collectionSlug: string;
  docs: CardRow[];
  /** The gallery's own fixed filter, ANDed into every fetch. */
  filter?: Record<string, unknown>;
  /** The collection's icon, drawn on cards without an image. */
  placeholderIcon?: ReactNode;
  /** Payload's `populate` for the card image's upload. */
  populate?: PopulateType;
  /** The fields `docs` hold, sent with every fetch. Unset when they are whole records. */
  select?: SelectIncludeType;
  thumbnail: CardThumbnail;
};

/** The gallery's grid: one card per document on the current page. */
export function GalleryViewClient({
  Card,
  canToggleDone,
  collectionSlug,
  docs,
  filter,
  placeholderIcon,
  populate,
  select,
  thumbnail,
}: GalleryViewClientProps) {
  const { i18n } = useTranslation();
  const { config, getEntityConfig } = useConfig();
  const { query } = useListQuery();
  const refresh = useLiveRefresh();
  const { columns: columnState } = useTableColumns();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const useAsTitle = collectionConfig.admin?.useAsTitle;
  const [rows, setRows] = useState(docs);
  const [rowsSelect, setRowsSelect] = useState(select);
  const cardColumns = useMemo(
    () => getLoadedColumns(getViewCardColumns(columnState, useAsTitle), rowsSelect),
    [columnState, rowsSelect, useAsTitle],
  );

  const shownSelect = useRef(select);
  const liveSelect = useRef(select);

  useEffect(() => {
    setRows(docs);
    setRowsSelect(select);
    shownSelect.current = select;
  }, [docs, select]);

  const isShown = (read: SelectIncludeType | undefined) =>
    JSON.stringify(read) === JSON.stringify(shownSelect.current);

  const savedDoc = useSavedDoc({ collectionSlug, populate, select });
  const shownRows = useOverlaidRows(collectionSlug, rows);

  const replace = (doc: CardRow) =>
    setRows((current) => current.map((row) => (row.id === doc.id ? doc : row)));

  const remove = (ids: string[]) =>
    setRows((current) => current.filter((row) => !ids.includes(String(row.id))));

  const fetchShown = async (ids: string[], signal?: AbortSignal) => {
    const search = await buildViewSearchWhere({
      apiRoute: config.routes.api,
      collectionConfig,
      search: query.search,
      signal,
    });

    const result = await findRecords<{ docs: CardRow[] }>({
      api: config.routes.api,
      collectionSlug,
      query: {
        depth: 1,
        limit: ids.length,
        pagination: false,
        populate,
        select,
        where: { and: [filter, query.where, search, { id: { in: ids } }].filter(Boolean) },
      },
      signal,
    });

    return result.docs;
  };

  const checks = useRef(new Map<string, number>());

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    const previous =
      event.type === 'saved' && event.operation === 'update'
        ? rows.find(({ id }) => String(id) === String(event.doc.id))
        : undefined;

    if (event.type !== 'saved' || !previous) {
      refresh();

      return;
    }

    const id = String(event.doc.id);
    const check = (checks.current.get(id) ?? 0) + 1;

    checks.current.set(id, check);
    void savedDoc(event.doc, previous, (doc) => (isShown(select) ? replace(doc) : refresh()));

    if (!filter && !query.where && !query.search) return;

    void fetchShown([id]).then(
      (shown) => {
        if (shown.length || checks.current.get(id) !== check) return;

        remove([id]);
        refresh();
      },
      () => undefined,
    );
  });

  useLiveRecords<CardRow>({
    apply: ({ docs, missing, removed }) => {
      if (!isShown(liveSelect.current)) {
        refresh();

        return;
      }

      const shown = new Set(rows.map(({ id }) => String(id)));

      docs.forEach(replace);
      remove([...missing, ...removed]);

      if (
        docs.some(({ id }) => !shown.has(String(id))) ||
        [...missing, ...removed].some((id) => shown.has(id))
      ) {
        refresh();
      }
    },
    collectionSlug,
    fetch: (ids, signal) => {
      liveSelect.current = select;

      return fetchShown(ids, signal);
    },
    resync: refresh,
    rows,
  });

  return (
    <RelationshipProvider>
      <CardProvider
        canToggleDone={canToggleDone}
        collectionSlug={collectionSlug}
        onSave={replace}
        placeholderIcon={placeholderIcon}
        populate={populate}
      >
        <CardGrid
          ariaLabel={getTranslation(collectionConfig.labels.plural, i18n)}
          className="collection-gallery"
          getKey={(row) => String(row.id)}
          items={shownRows}
          renderItem={(row) => (
            <GalleryDocumentCard
              Card={Card}
              cardColumns={cardColumns}
              collectionConfig={collectionConfig}
              row={row}
              thumbnail={thumbnail}
            />
          )}
        />
      </CardProvider>
    </RelationshipProvider>
  );
}

/** The gallery's page controls, with the view's own page sizes. */
export function GalleryPageControls({ limits }: { limits?: number[] }) {
  const { data, handlePageChange, handlePerPageChange, query } = useListQuery();

  if (!data?.docs.length) return null;

  return (
    <PageControlsComponent
      data={data}
      handlePageChange={handlePageChange}
      handlePerPageChange={handlePerPageChange}
      limit={Number(query.limit) || data.limit}
      limits={limits}
    />
  );
}
