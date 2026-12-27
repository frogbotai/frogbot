'use client';

import { Link, useConfig } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { formatAdminURL } from 'payload/shared';
import { Fragment, useEffect } from 'react';

import { ShimmerEffect } from '../../../components/shimmer-effect.js';
import { toRelatedValues } from '../RelationshipCell/index.client.js';
import {
  RelationshipProvider,
  useRelationshipDocuments,
} from '../RelationshipCell/provider.client.js';
import { useRelatedTitle } from '../RelationshipCell/useRelatedTitle.js';

type RelatedTitlesProps = { field: ClientField; value: unknown };

function Titles({ field, value }: RelatedTitlesProps) {
  const {
    config: {
      routes: { admin: adminRoute },
    },
  } = useConfig();

  const values = toRelatedValues(field, value);
  const { documents, getRelationships } = useRelationshipDocuments(values);
  const titleOf = useRelatedTitle(documents);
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
    const title = titleOf({ relationTo, value: id });

    return (
      <Fragment key={`${relationTo}:${id}`}>
        {title === undefined ? (
          <ShimmerEffect className="fb-read-only__shimmer" />
        ) : (
          <Link
            className="fb-read-only__link"
            href={formatAdminURL({
              adminRoute,
              path: `/collections/${relationTo}/${encodeURIComponent(String(id))}`,
            })}
            prefetch={false}
          >
            {title}
          </Link>
        )}
        {index < values.length - 1 && ', '}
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
