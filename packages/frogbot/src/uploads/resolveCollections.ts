import { mergeCollection } from '../collections/config/merge.js';
import type { CollectionConfig } from '../collections/config/types.js';
import { validateCollectionMarkers } from '../collections/config/validateMarkers.js';
import { resolveAvatarFields } from '../fields/baseFields/avatar/resolve.js';
import type { Block } from '../fields/config/types.js';
import { defaultFilesCollection, defaultFoldersCollection } from './collection.js';
import type { SanitizedFilesConfig } from './types.js';

export type ResolveFilesCollectionProps = {
  blocks?: Block[];
  collections: CollectionConfig[];
};

/** Finds the `file: true` collection, fills in its defaults, and points avatar fields at it. */
export function resolveFilesCollection({ blocks, collections }: ResolveFilesCollectionProps): {
  collections: CollectionConfig[];
  files?: SanitizedFilesConfig;
} {
  validateCollectionMarkers(collections);
  const marked = collections.filter((collection) => collection.file === true);
  if (marked.length > 1) {
    throw new Error(
      `[frogbot] Multiple collections marked \`file: true\` (${marked.map((collection) => collection.slug).join(', ')}). Mark exactly one.`,
    );
  }

  const existing = marked[0];
  if (existing) {
    const slug = existing.slug;

    if (existing.upload === false) {
      throw new Error(`[frogbot] Files collection '${slug}' cannot set \`upload: false\`.`);
    }

    const resolved = [...collections];
    const folders =
      collections.find((collection) => collection.folders) ?? defaultFoldersCollection();

    resolved[collections.indexOf(existing)] = mergeCollection({
      user: existing,
      base: defaultFilesCollection({ slug, folders: folders.slug }),
      reservedFields: [],
      feature: 'files',
    });

    if (!collections.includes(folders)) resolved.push(folders);

    const files = { slug };

    return { collections: resolveAvatarFields({ blocks, collections: resolved, files }), files };
  }

  return { collections: resolveAvatarFields({ blocks, collections }), files: undefined };
}
