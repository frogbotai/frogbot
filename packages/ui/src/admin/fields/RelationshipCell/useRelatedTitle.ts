'use client';

import { useConfig, useTranslation } from '@payloadcms/ui';
import { formatDocTitle } from '@payloadcms/ui/shared';

import { type RelatedValue, useRelationshipDocuments } from './provider.client.js';

/** Reads a related record's title: undefined while it loads, and `Untitled - ID: 7` when it has none or can't be read. */
export function useRelatedTitle(): (related: RelatedValue) => string | undefined {
  const { config, getEntityConfig } = useConfig();
  const { i18n, t } = useTranslation();
  const { documents } = useRelationshipDocuments();

  return ({ relationTo, value }) => {
    const doc = documents[relationTo]?.[value];
    const untitled = `${t('general:untitled')} - ID: ${value}`;

    if (doc === null || doc === undefined) return undefined;
    if (doc === false) return untitled;

    return formatDocTitle({
      collectionConfig: getEntityConfig({ collectionSlug: relationTo }),
      data: doc,
      dateFormat: config.admin.dateFormat,
      fallback: untitled,
      i18n,
    });
  };
}
