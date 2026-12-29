import type { CollectionOverrides } from 'frogbot';

export type MentionsPluginOptions = {
  overrides?: CollectionOverrides;
};

/** What the plugin stores in the config's `custom`, under `plugin-mentions`. */
export type MentionsConfig = {
  /** The comments collection, when plugin-comments is installed: its mentions link the commented record. */
  commentsSlug?: string;
  /** Whether the app has `localization`, so rich text can differ by locale. */
  localized: boolean;
  slug: string;
  /** Collections whose rich text is indexed. */
  sources: string[];
  /** Collections a chip can link to. */
  targets: string[];
};
