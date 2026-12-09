import { getTranslation, type I18nClient } from '@payloadcms/translations';
import type { SanitizedCollectionConfig } from 'payload';

/** `New task`: the localized word for new and the singular label, lowercased in English. */
export function createLabelFor(
  collectionConfig: Pick<SanitizedCollectionConfig, 'labels'>,
  i18n: I18nClient,
) {
  const singular = getTranslation(collectionConfig.labels.singular, i18n);
  const label = i18n.language.startsWith('en') ? singular.toLocaleLowerCase('en') : singular;

  return i18n.t('general:newLabel', { label });
}
