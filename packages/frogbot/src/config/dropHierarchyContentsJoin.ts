import type { SanitizedConfig } from 'payload';
import { HIERARCHY_CONTENTS_FIELD } from 'payload/shared';

/**
 * Removes the contents join Payload adds to every hierarchy collection, such as folders. FrogBot
 * doesn't expose it, the admin never reads it, and it fails every read of the hierarchy when a
 * contained collection's read access filters on a has-many relationship: Payload's join across
 * several collections can only filter on plain columns.
 */
export function dropHierarchyContentsJoin(built: SanitizedConfig): SanitizedConfig {
  for (const collection of built.collections) {
    const isContents = (field: { name?: string; type: string }) =>
      field.type === 'join' && field.name === HIERARCHY_CONTENTS_FIELD;

    if (!collection.fields.some(isContents)) continue;

    collection.fields = collection.fields.filter((field) => !isContents(field));
    collection.flattenedFields = collection.flattenedFields.filter((field) => !isContents(field));

    collection.polymorphicJoins = collection.polymorphicJoins.filter(
      (join) => join.field.name !== HIERARCHY_CONTENTS_FIELD,
    );
  }

  return built;
}
