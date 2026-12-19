'use client';

import './index.css';

import { Link, Thumbnail, useConfig, useIntersect, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { ClientCollectionConfig, ClientField, DefaultCellComponentProps } from 'payload';
import { formatAdminURL, getBestFitFromSizes, isImage } from 'payload/shared';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';

import { ShimmerEffect } from '../../../components/shimmer-effect.js';
import { toCellData } from '../../views/cells.js';
import { useRelationshipDocuments } from './provider.client.js';

/** Props for {@link RelationshipCell}. */
export type RelationshipCellProps = DefaultCellComponentProps & {
  /** What a real empty renders: nothing on cards and lists, a dash in a record. */
  empty?: 'blank' | 'dash';
};

export type RelatedValue = { relationTo: string; value: number | string };

type RelatedDoc = Record<string, unknown> & { id: number | string };

/** Dispatched on a `.fb-relationship-cell` to load its values before it scrolls into view. */
export const RELATIONSHIP_LOAD_EVENT = 'fb-relationship-cell-load';

const TOTAL_TO_SHOW = 3;

export function toRelatedValues(field: ClientField, cellData: unknown): RelatedValue[] {
  const raw =
    field.type === 'join' ? (cellData as { docs?: unknown } | null | undefined)?.docs : cellData;

  const items = (Array.isArray(raw) ? raw : [raw]).map(toCellData);
  const relationTo =
    'relationTo' in field && typeof field.relationTo === 'string'
      ? field.relationTo
      : 'collection' in field && typeof field.collection === 'string'
        ? field.collection
        : undefined;

  return items.flatMap((item): RelatedValue[] => {
    if (item && typeof item === 'object' && 'relationTo' in item && 'value' in item) {
      return [item as RelatedValue];
    }

    if ((typeof item === 'number' || typeof item === 'string') && item !== '' && relationTo) {
      return [{ relationTo, value: item }];
    }

    return [];
  });
}

function FilePreview({
  collectionConfig,
  doc,
  label,
}: {
  collectionConfig: ClientCollectionConfig;
  doc: RelatedDoc;
  label: string;
}) {
  const mimeType = typeof doc.mimeType === 'string' ? doc.mimeType : undefined;
  const thumbnailURL = typeof doc.thumbnailURL === 'string' ? doc.thumbnailURL : undefined;
  const fileSrc =
    mimeType && isImage(mimeType)
      ? getBestFitFromSizes({
          sizes: doc.variants as Parameters<typeof getBestFitFromSizes>[0]['sizes'],
          thumbnailURL,
          url: typeof doc.url === 'string' ? doc.url : '',
          width: typeof doc.width === 'number' ? doc.width : undefined,
        })
      : thumbnailURL;

  const uploadConfig = collectionConfig.upload;

  return (
    <div className="file">
      <Thumbnail
        className="file__thumbnail"
        collectionSlug={collectionConfig.slug}
        doc={{ ...doc, filename: label }}
        fileSrc={fileSrc}
        imageCacheTag={uploadConfig?.cacheTags ? (doc.updatedAt as string) : undefined}
        size="small"
        uploadConfig={uploadConfig}
      />
      <span className="file__filename">{label}</span>
    </div>
  );
}

/**
 * The cell for relationship, upload and join fields. It loads its values once visible, or on
 * {@link RELATIONSHIP_LOAD_EVENT}, batched through FrogBot's `RelationshipProvider` (or Payload's,
 * in tables Payload renders), shows a fixed-size shimmer while they load, and never prints
 * Payload's `<No {label}>` text: a real empty is blank, or a dash in a record.
 */
export function RelationshipCell(props: RelationshipCellProps) {
  const {
    cellData,
    collectionSlug,
    empty = 'blank',
    field,
    link,
    linkURL,
    onClick,
    rowData,
    viewType,
  } = props;

  const {
    config: {
      admin: { dateFormat },
      routes: { admin: adminRoute },
    },
    getEntityConfig,
  } = useConfig();

  const { i18n, t } = useTranslation();
  const [intersectionRef, entry] = useIntersect();
  const { documents, getRelationships } = useRelationshipDocuments();
  const all = toRelatedValues(field, cellData);
  const values = all.slice(0, TOTAL_TO_SHOW);
  const key = JSON.stringify(values);
  const requested = useRef<string>(undefined);
  const rendered = all.length > 0;
  const node = useRef<HTMLDivElement>(null);
  const [wanted, setWanted] = useState(false);
  const visible =
    wanted ||
    (typeof window !== 'undefined' &&
      entry !== undefined &&
      entry.boundingClientRect.top < window.innerHeight);

  useEffect(() => {
    const element = node.current;
    const want = () => setWanted(true);

    element?.addEventListener(RELATIONSHIP_LOAD_EVENT, want);

    return () => element?.removeEventListener(RELATIONSHIP_LOAD_EVENT, want);
  }, [rendered]);

  useEffect(() => {
    if (!visible || requested.current === key) return;
    requested.current = key;
    const missing = values.filter(
      ({ relationTo, value }) => documents[relationTo]?.[value] === undefined,
    );

    if (missing.length) getRelationships(missing);
  }, [documents, getRelationships, key, values, visible]);

  if (!rendered) {
    return empty === 'dash' ? <span className="fb-relationship-cell__empty">—</span> : null;
  }

  const untitled = (value: number | string) => `${t('general:untitled')} - ID: ${value}`;

  const items = values.map(({ relationTo, value }, index) => {
    const doc = documents[relationTo]?.[value] as false | null | RelatedDoc | undefined;
    const relatedCollection = getEntityConfig({ collectionSlug: relationTo });
    let content: ReactNode;

    if (doc === false) content = untitled(value);
    else if (!doc) {
      content = <ShimmerEffect className="fb-relationship-cell__shimmer" disableInlineStyles />;
    } else {
      const label = formatDocTitle({
        collectionConfig: relatedCollection,
        data: doc,
        dateFormat,
        fallback: untitled(value),
        i18n,
      });

      const previewAllowed =
        ('displayPreview' in field ? field.displayPreview : undefined) ??
        relatedCollection?.upload?.displayPreview ??
        true;

      content =
        field.type === 'upload' && previewAllowed && relatedCollection ? (
          <FilePreview collectionConfig={relatedCollection} doc={doc} label={label} />
        ) : (
          label
        );
    }

    return (
      <Fragment key={`${relationTo}:${value}`}>
        {content}
        {index < values.length - 1 && ', '}
      </Fragment>
    );
  });

  const more =
    all.length > TOTAL_TO_SHOW &&
    t('fields:itemsAndMore', { count: all.length - TOTAL_TO_SHOW, items: '' });

  const body = (
    <div
      className="relationship-cell fb-relationship-cell"
      ref={(element) => {
        node.current = element;
        if (element) intersectionRef(element);
      }}
    >
      {items}
      {more}
    </div>
  );

  if (typeof onClick === 'function') {
    return (
      <button
        className="fb-relationship-cell__action fb-slide-none"
        onClick={() => onClick({ cellData, collectionSlug, rowData })}
        type="button"
      >
        {body}
      </button>
    );
  }

  if (link) {
    const href =
      linkURL ??
      formatAdminURL({
        adminRoute,
        path: `/collections/${collectionSlug}${viewType === 'trash' ? '/trash' : ''}/${encodeURIComponent(String(rowData.id))}`,
      });

    return (
      <Link href={href} prefetch={false}>
        {body}
      </Link>
    );
  }

  return body;
}
