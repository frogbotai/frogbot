import type { CollectionConfig } from '../../collections/config/types.js';
import { flattenTopLevelFields } from '../../seams/config.js';
import type { Block, Field, TabAsField } from '../config/types.js';
import { traverseFields } from '../traverseFields.js';

export type AssertTopLevelOnlyArgs = {
  blocks?: Block[];
  collections: CollectionConfig[];
  factory: string;
  isKind: (field: Field | TabAsField) => boolean;
};

/** Refuses a field kind anywhere but the top level of a collection, such as an `aiField` in an array. */
export function assertTopLevelOnly({
  blocks = [],
  collections,
  factory,
  isKind,
}: AssertTopLevelOnlyArgs): void {
  const refuse = (fields: (Field | TabAsField)[], where: string) => {
    traverseFields({
      fields,
      callback: ({ field }) => {
        if (isKind(field) && 'name' in field) {
          throw new Error(
            `[frogbot] ${factory} "${field.name}" must be a top-level field of a collection; found in ${where}`,
          );
        }
      },
    });
  };

  for (const { fields, slug } of blocks) refuse(fields, `block "${slug}"`);

  for (const { fields, slug } of collections) {
    refuse(
      flattenTopLevelFields(fields).filter((field) => !isKind(field)),
      `an array, blocks, group or named tab in collection "${slug}"`,
    );
  }
}
