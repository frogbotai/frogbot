import type { JoinField } from 'frogbot';

import { defaultMentionsSlug } from '../collection.js';

/** Marks the join fields `mentionsPlugin()` points at its collection. */
export const MENTIONED_IN = 'plugin-mentions:mentionedIn';

/** Options for `mentionedInField()`: any join field option but the joined collection. */
export type MentionedInFieldOptions = Partial<Omit<JoinField, 'collection' | 'on' | 'type'>>;

/**
 * A "Mentioned in" list: every record whose rich text mentions this one, limited to records the
 * viewer may read, with no count of the rest. Place it anywhere in a collection's `fields`, for
 * example `mentionedInField({ admin: { position: 'sidebar' } })`. Needs `mentionsPlugin()`.
 */
export function mentionedInField(options: MentionedInFieldOptions = {}): JoinField {
  return {
    name: 'mentionedIn',
    label: 'Mentioned in',
    ...options,
    type: 'join',
    collection: defaultMentionsSlug,
    on: 'target',
    defaultSort: '-createdAt',
    admin: {
      allowCreate: false,
      defaultColumns: ['source', 'excerpt', 'createdBy', 'createdAt'],
      ...options.admin,
    },
    custom: { ...options.custom, [MENTIONED_IN]: true },
  };
}
