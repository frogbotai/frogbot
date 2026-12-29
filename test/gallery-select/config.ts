import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';

const Records: CollectionConfig = {
  slug: 'records',
  access: openAccess,
  admin: { useAsDone: 'done', useAsThumbnail: 'cover', useAsTitle: 'title' },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', localized: true },
    { name: 'done', type: 'checkbox' },
    { name: 'body', type: 'textarea' },
    { name: 'summary', type: 'textarea', localized: true },
    { name: 'status', type: 'select', options: ['todo', 'doing'], defaultValue: 'todo' },
    { name: 'tags', type: 'select', hasMany: true, options: ['red', 'blue'] },
    { name: 'due', type: 'date', timezone: true },
    { name: 'owner', type: 'relationship', relationTo: 'people' },
    { name: 'links', type: 'relationship', hasMany: true, relationTo: ['people', 'records'] },
    { name: 'cover', type: 'upload', relationTo: 'images' },
    { name: 'ownerName', type: 'text', virtual: 'owner.name' },
    { name: 'spot', type: 'point' },
    {
      name: 'boss',
      type: 'relationship',
      relationTo: 'people',
      access: { read: ({ doc }) => (doc as { city?: string } | undefined)?.city !== 'Oslo' },
    },
    { name: 'bossName', type: 'text', virtual: 'boss.name' },
    { name: 'groupOwnerName', type: 'text', virtual: 'meta.lead.name' },
    { name: 'groupMateName', type: 'text', virtual: 'meta.mate.name' },
    {
      type: 'collapsible',
      label: 'More',
      fields: [{ name: 'city', type: 'text' }],
    },
    {
      name: 'meta',
      type: 'group',
      fields: [
        { name: 'kind', type: 'text' },
        { name: 'at', type: 'date', timezone: true },
        { name: 'lead', type: 'relationship', relationTo: 'people' },
        { name: 'mate', type: 'relationship', relationTo: 'people' },
        { name: 'notes', type: 'textarea' },
        { name: 'deep', type: 'group', fields: [{ name: 'code', type: 'text' }] },
      ],
    },
    {
      type: 'tabs',
      tabs: [
        { name: 'extra', fields: [{ name: 'size', type: 'number' }] },
        { label: 'Plain', fields: [{ name: 'plain', type: 'text' }] },
      ],
    },
    { name: 'steps', type: 'array', fields: [{ name: 'text', type: 'text' }] },
    { name: 'mentions', type: 'join', collection: 'people', on: 'record' },
    {
      name: 'bodySize',
      type: 'number',
      virtual: true,
      hooks: { afterRead: [({ siblingData }) => String(siblingData.body ?? '').length] },
    },
    {
      name: 'salary',
      type: 'number',
      access: { read: ({ doc }) => (doc as { city?: string } | undefined)?.city !== 'Oslo' },
    },
    { name: 'secret', type: 'text', access: { read: () => false } },
  ],
};

const People: CollectionConfig = {
  slug: 'people',
  access: openAccess,
  admin: { useAsTitle: 'name' },
  defaultPopulate: { name: true },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'bio', type: 'textarea' },
    { name: 'record', type: 'relationship', relationTo: 'records' },
  ],
};

const Images: CollectionConfig = {
  slug: 'images',
  access: openAccess,
  file: true,
  fields: [{ name: 'alt', type: 'text' }],
};

export default await buildTestConfig({
  collections: [Records, People, Images],
  localization: { defaultLocale: 'en', fallback: true, locales: ['en', 'de'] },
});
