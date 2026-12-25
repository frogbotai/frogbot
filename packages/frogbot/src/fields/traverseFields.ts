import { traverseFields as payloadTraverseFields } from 'payload';

import { toPayloadTraverseFieldsArgs } from '../seams/config.js';
import type { Block, Field, FlattenedBlock, FlattenedField, TabAsField } from './config/types.js';

/**
 * Called once per field. Return `true` to stop the walk, or call `next()` to skip the field's
 * children and go on to its next sibling.
 */
export type TraverseFieldsCallback = (args: {
  /** The current field. A named tab comes as `type: 'tab'`. */
  field: Field | TabAsField;
  /** Skips the current field's children. */
  next?: () => void;
  parentIsLocalized: boolean;
  /** The dot path of the field's parent, such as `layout.0.columns`; `''` at the top. */
  parentPath: string;
  /** The parent's data, when the walk was given `ref`. */
  parentRef?: unknown;
  /** The field's data, when the walk was given `ref`. */
  ref?: unknown;
}) => boolean | void;

/** The argument of `traverseFields`. */
export type TraverseFieldsProps = {
  callback: TraverseFieldsCallback;
  /** Where block slugs resolve, usually `req.frogbot.config`. Without it, a blocks field that names a block by slug skips it. */
  config?: { blocks?: readonly (Block | FlattenedBlock)[] };
  fields: readonly (Field | FlattenedField | TabAsField)[];
  /** Create empty objects and arrays in `ref` where data is missing, so every field is visited. */
  fillEmpty?: boolean;
  /** Visit leaf fields before their parents. The callback's return value is then ignored. */
  leavesFirst?: boolean;
  parentIsLocalized?: boolean;
  parentPath?: string;
  parentRef?: unknown;
  /** A document's data, walked alongside the fields: each callback gets the data at its field. */
  ref?: unknown;
};

/**
 * Walks fields depth first, into arrays, blocks, groups, rows, collapsibles and tabs, calling
 * `callback` for each one.
 *
 * @example
 * traverseFields({
 *   config: req.frogbot.config,
 *   fields: req.frogbot.collections.pages.config.fields,
 *   callback: ({ field }) => {
 *     if (field.type === 'upload') uploads.push(field.relationTo);
 *   },
 * });
 */
export function traverseFields(props: TraverseFieldsProps): void {
  payloadTraverseFields(toPayloadTraverseFieldsArgs(props));
}
