'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useTranslation } from '@payloadcms/ui';
import { useCallback } from 'react';

/** A collection's record names as toasts use them, lowercase: `task` and `tasks`. */
export type RecordLabels = { plural: string; singular: string };

/** Reads a collection's singular and plural labels in the admin's language, lowercase. */
export function useRecordLabels(): (collectionSlug: string) => RecordLabels {
  const { getEntityConfig } = useConfig();
  const { i18n } = useTranslation();

  return useCallback(
    (collectionSlug: string) => {
      const labels = getEntityConfig({ collectionSlug })?.labels;

      return {
        plural: getTranslation(labels?.plural ?? collectionSlug, i18n).toLowerCase(),
        singular: getTranslation(labels?.singular ?? collectionSlug, i18n).toLowerCase(),
      };
    },
    [getEntityConfig, i18n],
  );
}
