import { getTranslation, type I18nClient } from '@payloadcms/translations';
import { type FlattenedField, getFieldByPath, type SanitizedCollectionConfig } from 'payload';

import type { TooltipField } from './tooltip.js';

type FieldWithOptions = { options: (string | { label: unknown; value: string })[] };

function hasOptions(field: FlattenedField): field is FlattenedField & FieldWithOptions {
  return 'options' in field && Array.isArray(field.options);
}

/** The tooltip fields for `paths`, leaving out the title and any path that names no field. */
export function resolveTooltipFields({
  collectionConfig,
  getCollection,
  i18n,
  paths = [],
}: {
  collectionConfig: SanitizedCollectionConfig;
  getCollection: (slug: string) => SanitizedCollectionConfig | undefined;
  i18n: I18nClient;
  paths?: string[];
}): TooltipField[] {
  return paths.flatMap((path): TooltipField[] => {
    if (path === collectionConfig.admin.useAsTitle) return [];
    const field = getFieldByPath({ fields: collectionConfig.flattenedFields, path })?.field;
    if (!field) return [];
    const label = 'label' in field && field.label ? getTranslation(field.label, i18n) : path;
    const relationTo =
      'relationTo' in field && typeof field.relationTo === 'string' ? field.relationTo : undefined;

    return [
      {
        date: field.type === 'date' || undefined,
        label,
        options: hasOptions(field)
          ? Object.fromEntries(
              field.options.map((option) =>
                typeof option === 'string'
                  ? [option, option]
                  : [option.value, getTranslation(option.label as string, i18n)],
              ),
            )
          : undefined,
        path,
        titleField: relationTo ? (getCollection(relationTo)?.admin.useAsTitle ?? 'id') : undefined,
      },
    ];
  });
}
