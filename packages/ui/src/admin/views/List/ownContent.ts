import type { SanitizedCollectionConfig } from 'payload';

import { resolveFieldAtPath } from '../fieldPath.js';

/**
 * Whether the page shows an app's own cell or description. Either may read other records, so no
 * comparison of the page's rows can tell whether it is out of date.
 */
export function hasOwnContent({
  collectionConfig,
  columns,
}: {
  collectionConfig: SanitizedCollectionConfig;
  columns: string[];
}): boolean {
  const { components, description } = collectionConfig.admin;

  if (components?.Description || typeof description === 'function') return true;

  return columns.some((accessor) => {
    const field = resolveFieldAtPath(collectionConfig.fields, accessor)?.field;

    const Cell =
      field?.admin &&
      'components' in field.admin &&
      field.admin.components &&
      'Cell' in field.admin.components
        ? field.admin.components.Cell
        : undefined;

    const path = Cell && typeof Cell === 'object' ? Cell.path : Cell;

    return Boolean(path) && !String(path).startsWith('@frogbotai/ui/');
  });
}
