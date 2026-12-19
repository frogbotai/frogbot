import type { CollectionConfig } from 'frogbot';

import { memosSlug } from '../shared';

/** A live preview collection whose panel header is replaced, so the panel has no preview. */
export const Memos: CollectionConfig = {
  slug: memosSlug,
  admin: {
    useAsTitle: 'title',
    livePreview: { url: ({ data }) => `/pages/${data.slug}` },
    components: { panel: { Header: '/components/PanelHeader#PanelHeader' } },
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'slug', type: 'text' },
  ],
};
