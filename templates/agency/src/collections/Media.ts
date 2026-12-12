import type { CollectionConfig } from 'frogbot';

import { mediaAccess } from '../roles';

/**
 * Client logos and project covers. Kept apart from Drive, so they don't fill anyone's drive, and
 * out of the sidebar: they are picked from a client's or project's panel.
 */
export const Media: CollectionConfig = {
  slug: 'media',
  access: mediaAccess,
  admin: { group: false, icon: 'image' },
  upload: { mimeTypes: ['image/*'] },
  fields: [{ name: 'alt', type: 'text' }],
};
