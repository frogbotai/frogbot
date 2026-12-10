import type { CollectionConfig } from 'frogbot';

/**
 * Drive's file store, reached from the Drive page rather than the sidebar. A new upload is shared
 * with everyone signed in to view, so teammates can open task attachments; the owner changes that
 * in Drive's sharing.
 */
export const Files: CollectionConfig = {
  slug: 'files',
  admin: { group: false, icon: 'file' },
  file: true,
  hooks: {
    beforeChange: [
      ({ data, operation }) =>
        operation === 'create' && data.grants === undefined
          ? { ...data, grants: [{ to: 'everyone', level: 'view' }] }
          : data,
    ],
  },
  fields: [],
};
