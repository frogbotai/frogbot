import type { CollectionConfig } from 'frogbot';

/**
 * Drive's file store. A new upload outside a folder is shared with everyone signed in to view, so
 * teammates see each other's profile photos; one in a folder follows the folder. The owner changes
 * that in Drive's sharing.
 */
export const Files: CollectionConfig = {
  slug: 'files',
  admin: { icon: 'file' },
  file: true,
  upload: { adminThumbnail: 'thumbnail' },
  hooks: {
    beforeChange: [
      ({ data, operation }) =>
        operation === 'create' &&
        data.everyone === undefined &&
        !data._h_folders
          ? { ...data, everyone: 'view' }
          : data,
    ],
  },
  fields: [],
};
