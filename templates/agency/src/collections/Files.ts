import type { CollectionConfig } from 'frogbot';

/**
 * Drive's file store, reached from the Drive page rather than the sidebar. A new upload outside a
 * folder is shared with everyone signed in to view, so teammates can open task attachments; one in
 * a folder follows the folder. The owner changes that in Drive's sharing.
 */
export const Files: CollectionConfig = {
  slug: 'files',
  admin: { group: false, icon: 'file' },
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
