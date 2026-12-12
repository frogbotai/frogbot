'use client';

import './GalleryView.css';

import { getTranslation } from '@payloadcms/translations';
import {
  CardGrid,
  PageControlsComponent,
  useConfig,
  useListQuery,
  useRouter,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import type { PopulateType } from 'payload';
import { type ComponentType, type ReactNode, useEffect, useMemo, useState } from 'react';

import { RelationshipProvider } from '../../fields/RelationshipCell/provider.client.js';
import { CardProvider } from '../cards/blocks/CardContext.client.js';
import type { CardRow } from '../cards/RecordCard.js';
import type { CardThumbnail } from '../cards/thumbnail.js';
import { useRecordPanelEvents } from '../panel/RecordPanelProvider.client.js';
import { getViewCardColumns } from '../preferences.js';
import { GalleryDocumentCard } from './GalleryDocumentCard.js';

export type GalleryViewClientProps = {
  Card?: ComponentType<{ row: CardRow }>;
  canToggleDone: boolean;
  collectionSlug: string;
  docs: CardRow[];
  /** The collection's icon, drawn on cards without an image. */
  placeholderIcon?: ReactNode;
  /** Payload's `populate` for the card image's upload. */
  populate?: PopulateType;
  thumbnail: CardThumbnail;
};

/** The gallery's grid: one card per document on the current page. */
export function GalleryViewClient({
  Card,
  canToggleDone,
  collectionSlug,
  docs,
  placeholderIcon,
  populate,
  thumbnail,
}: GalleryViewClientProps) {
  const router = useRouter();
  const { i18n } = useTranslation();
  const { getEntityConfig } = useConfig();
  const { columns: columnState } = useTableColumns();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const useAsTitle = collectionConfig.admin?.useAsTitle;
  const cardColumns = useMemo(
    () => getViewCardColumns(columnState, useAsTitle),
    [columnState, useAsTitle],
  );

  const [rows, setRows] = useState(docs);

  useEffect(() => setRows(docs), [docs]);

  useRecordPanelEvents((event) => {
    if (event.type !== 'closed') router.refresh();
  });

  const replace = (doc: CardRow) =>
    setRows((current) => current.map((row) => (row.id === doc.id ? doc : row)));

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
          items={rows}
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
