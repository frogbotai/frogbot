'use client';

import { Link, useConfig, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';
import type { ClientField } from 'payload';
import { formatAdminURL } from 'payload/shared';
import { Fragment, useEffect } from 'react';

import { ShimmerEffect } from '../../../components/shimmer-effect.js';
import { toRelatedValues } from '../RelationshipCell/index.client.js';
import {
  RelationshipProvider,
  useRelationshipDocuments,
} from '../RelationshipCell/provider.client.js';

type RelatedTitlesProps = { field: ClientField; value: unknown };

function Titles({ field, value }: RelatedTitlesProps) {
  const {
    config: {
      admin: { dateFormat },
      routes: { admin: adminRoute },
    },
    getEntityConfig,
  } = useConfig();

  const { i18n, t } = useTranslation();
  const { documents, getRelationships } = useRelationshipDocuments();
  const values = toRelatedValues(field, value);
  const key = JSON.stringify(values);

  useEffect(() => {
    const missing = values.filter(
      ({ relationTo, value: id }) => documents[relationTo]?.[id] === undefined,
    );

    if (missing.length) getRelationships(missing);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is `values` by content; `documents` changing must not request again
  }, [key, getRelationships]);

  if (!values.length) return '—';

  return values.map(({ relationTo, value: id }, index) => {
    const doc = documents[relationTo]?.[id];
    const untitled = `${t('general:untitled')} - ID: ${id}`;
    const separator = index < values.length - 1 ? ', ' : null;

    if (doc === null || doc === undefined) {
      return (
        <Fragment key={`${relationTo}:${id}`}>
          <ShimmerEffect className="fb-read-only__shimmer" disableInlineStyles />
          {separator}
        </Fragment>
      );
    }

    const label =
      doc === false
        ? untitled
        : formatDocTitle({
            collectionConfig: getEntityConfig({ collectionSlug: relationTo }),
            data: doc,
            dateFormat,
            fallback: untitled,
            i18n,
          });

    return (
      <Fragment key={`${relationTo}:${id}`}>
        <Link
          className="fb-read-only__link"
          href={formatAdminURL({
            adminRoute,
            path: `/collections/${relationTo}/${encodeURIComponent(String(id))}`,
          })}
          prefetch={false}
        >
          {label}
        </Link>
        {separator}
      </Fragment>
    );
  });
}

/** A relationship's related records by title, comma-separated, each a plain link to its record. */
export function RelatedTitles(props: RelatedTitlesProps) {
  return (
    <RelationshipProvider>
      <Titles {...props} />
    </RelationshipProvider>
  );
}
