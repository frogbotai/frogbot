import type { CollectionConfig, Field } from 'frogbot';

/** Overrides for the mentions collection, in Payload's collection-override shape. */
export type MentionsCollectionOverrides = Partial<Omit<CollectionConfig, 'fields'>> & {
  fields?: (args: { defaultFields: Field[] }) => Field[];
};

export type MentionsPluginOptions = {
  overrides?: MentionsCollectionOverrides;
};

/** What the plugin stores in the config's `custom`, under `plugin-mentions`. */
export type MentionsConfig = {
  /** The comments collection, when plugin-comments is installed: its mentions link the commented record. */
  commentsSlug?: string;
  slug: string;
  /** Collections whose rich text is indexed. */
  sources: string[];
  /** Collections a chip can link to. */
  targets: string[];
};
