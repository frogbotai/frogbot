import type { Field, TabAsField } from '../fields/config/types.js';
import { flattenTopLevelFields } from '../seams/config.js';

/** The fields along a top-level name or a dot path into groups and named tabs, or `undefined`. */
export function resolveFieldPath(
  fields: Field[],
  path: string,
): (Field | TabAsField)[] | undefined {
  const [name, ...rest] = path.split('.');
  const field = flattenTopLevelFields(fields).find(
    (candidate) => 'name' in candidate && candidate.name === name,
  );

  if (!field) return undefined;
  if (rest.length === 0) return [field];
  if (field.type !== 'group' && field.type !== 'tab') return undefined;

  const inner = resolveFieldPath(field.fields, rest.join('.'));

  return inner && [field, ...inner];
}
