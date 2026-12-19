import type { CollectionConfig } from 'frogbot';

import { reviewsSlug, serverURL } from '../shared';

/** Live Preview with its own `edit.PublishButton`: a review flow in Publish's place. */
export const Reviews: CollectionConfig = {
  slug: reviewsSlug,
  admin: {
    useAsTitle: 'title',
    livePreview: { url: `${serverURL}/pages/notes` },
    components: { edit: { PublishButton: '/components/ReviewButton#ReviewButton' } },
  },
  versions: { drafts: { autosave: { interval: 100 } } },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'review',
      type: 'select',
      defaultValue: 'draft',
      options: ['draft', 'in-review', 'approved'],
    },
  ],
};
