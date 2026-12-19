import type { CollectionConfig } from 'frogbot';

import { publishUpdate } from '../hooks/rules';
import { healthOptions } from '../options';
import { teamAccess } from '../roles';

/** A weekly status post on a project, saved as a draft, then published. */
export const Updates: CollectionConfig = {
  slug: 'updates',
  defaultSort: '-createdAt',
  access: teamAccess,
  versions: { drafts: true },
  hooks: { afterChange: [publishUpdate] },
  admin: {
    group: 'Team',
    icon: 'megaphone',
    useAsTitle: 'title',
    panel: { properties: ['project', 'health', 'author'] },
    views: [
      {
        type: 'list',
        defaultFields: ['title', 'project', 'health', 'author', '_status'],
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'project',
      type: 'relationship',
      relationTo: 'projects',
      required: true,
    },
    {
      name: 'health',
      type: 'select',
      defaultValue: 'on-track',
      options: healthOptions,
    },
    {
      name: 'author',
      type: 'relationship',
      relationTo: 'users',
      defaultValue: ({ user }) => user?.id,
    },
    { name: 'body', type: 'richText' },
  ],
};
