import type { CollectionConfig } from 'frogbot';

import { bodyText } from '../hooks/playbooks';
import { teamAccess } from '../roles';

/** A how-we-work page. It saves as you type and publishes when ready. */
export const Playbooks: CollectionConfig = {
  slug: 'playbooks',
  defaultSort: 'title',
  access: teamAccess,
  trash: true,
  versions: { drafts: { autosave: true } },
  search: {
    content: { lexical: { fields: ['title', 'bodyText'] } },
  },
  admin: {
    group: 'Team',
    icon: 'book-open',
    useAsTitle: 'title',
    panel: { properties: ['category'] },
    views: [
      {
        type: 'list',
        defaultFields: ['title', 'category', '_status', 'updatedAt'],
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'category',
      type: 'select',
      options: [
        { label: 'Sales', value: 'sales', color: 'blue' },
        { label: 'Delivery', value: 'delivery', color: 'green' },
        { label: 'Design', value: 'design', color: 'pink' },
        { label: 'Operations', value: 'operations', color: 'gray' },
        { label: 'People', value: 'people', color: 'purple' },
      ],
    },
    { name: 'body', type: 'richText' },
    {
      name: 'bodyText',
      type: 'textarea',
      admin: { hidden: true },
      hooks: { beforeChange: [bodyText] },
    },
  ],
};
