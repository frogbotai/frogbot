import type { CollectionConfig } from 'frogbot';

import { notesSlug, serverURL } from '../shared';

/** A live preview collection with a string URL, which Payload keeps on create. */
export const Notes: CollectionConfig = {
  slug: notesSlug,
  admin: {
    useAsTitle: 'title',
    livePreview: { url: `${serverURL}/pages/notes` },
  },
  fields: [{ name: 'title', type: 'text', required: true }],
};
