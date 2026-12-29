import type { SanitizedCollectionConfig } from 'payload';

import { resolveFieldAtPath } from '../fieldPath.js';

const isOwn = (component: unknown) => {
  const path =
    component && typeof component === 'object' && 'path' in component ? component.path : component;

  return typeof path === 'string' && path !== '' && !path.startsWith('@frogbotai/ui/');
};

/**
 * Whether the page shows an app's own cell, column header or description. Either may read other records, so no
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

    const own: { Cell?: unknown; Label?: unknown } =
      (field?.admin && 'components' in field.admin && field.admin.components) || {};

    return isOwn(own.Cell) || isOwn(own.Label);
  });
}
