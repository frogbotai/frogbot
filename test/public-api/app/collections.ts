import { type CollectionConfig, ValidationError } from 'frogbot';

import { Hero } from './blocks.js';

export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Page', plural: 'Pages' },
  access: {
    create: () => true,
    delete: () => true,
    read: () => true,
    update: ({ req }) =>
      req.user?.email === 'author@frogbot.local'
        ? { title: { equals: 'mine' } }
        : req.user?.email === 'editor@frogbot.local',
  },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      type: 'collapsible',
      label: 'Layout',
      fields: [{ name: 'layout', type: 'blocks', blocks: [Hero, 'quote'] }],
    },
    { name: 'seo', type: 'group', fields: [{ name: 'description', type: 'textarea' }] },
  ],
};

export const Media: CollectionConfig = {
  slug: 'media',
  access: { create: () => true, read: () => true, update: () => true, delete: () => true },
  upload: { staticDir: 'media' },
  fields: [{ name: 'alt', type: 'text' }],
};

export const Orders: CollectionConfig = {
  slug: 'orders',
  access: { create: () => true, read: () => true, update: () => true, delete: () => true },
  fields: [
    {
      name: 'total',
      type: 'number',
      hooks: {
        beforeChange: [
          ({ value }) => {
            if (typeof value === 'number' && value < 0) {
              throw new ValidationError({
                collection: 'orders',
                errors: [{ path: 'total', message: 'A total can’t be negative.' }],
              });
            }

            return value;
          },
        ],
      },
    },
  ],
};
