import type { SanitizedCollectionConfig } from 'payload';

import { getOptionColors } from '../../fields/optionColor.js';
import { getPath } from '../cells.js';
import { resolveFieldAtPath } from './cellEdit/fieldPath.js';

/** The rows' colors by row ID, from the option each row has in the view's `color` field. */
export function findRowColors({
  collectionConfig,
  color,
  rows,
}: {
  collectionConfig: SanitizedCollectionConfig;
  color: string | undefined;
  rows: Record<string, unknown>[];
}): Record<string, string> | undefined {
  const field = color ? resolveFieldAtPath(collectionConfig.fields, color)?.field : undefined;
  const colors = field ? getOptionColors(field) : undefined;

  if (!color || !colors) return undefined;

  return Object.fromEntries(
    rows.flatMap((row) => {
      const value: unknown = getPath(row, color);
      const key = String(Array.isArray(value) ? value[0] : value);

      return Object.hasOwn(colors, key) ? [[String(row.id), colors[key]]] : [];
    }),
  );
}
