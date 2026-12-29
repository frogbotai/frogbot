import type { CollectionConfig, CollectionOverrides, Field, Plugin } from 'frogbot';

export type NotesPluginOptions = {
  overrides?: CollectionOverrides;
};

export function createNotesCollection({
  fields,
  ...overrides
}: CollectionOverrides = {}): CollectionConfig {
  const defaultFields: Field[] = [
    { name: 'title', type: 'text', required: true },
    { name: 'body', type: 'textarea' },
  ];

  return {
    ...overrides,
    slug: overrides.slug ?? 'notes',
    access: { read: ({ req }) => Boolean(req.user), ...overrides.access },
    admin: { useAsTitle: 'title', ...overrides.admin },
    fields: fields ? fields({ defaultFields }) : defaultFields,
  };
}

export function notesPlugin(options: NotesPluginOptions = {}): Plugin {
  const notes = createNotesCollection(options.overrides);

  return (config) => {
    if (config.collections.some(({ slug }) => slug === notes.slug)) {
      throw new Error(`[plugin-notes] Collection slug '${notes.slug}' already exists.`);
    }

    return {
      ...config,
      collections: [...config.collections, notes],
    };
  };
}
