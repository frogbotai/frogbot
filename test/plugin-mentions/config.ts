import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { mentionedInField, mentionsPlugin } from '@frogbotai/plugin-mentions';
import { notificationsPlugin } from '@frogbotai/plugin-notifications';
import { lexicalEditor, MentionFeature } from '@frogbotai/richtext-lexical';
import type { Access, AgentSlug, CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';

const isAna: Access = ({ req }) => req.user?.email === 'ana@frogbot.local';

const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'name' },
  auth: true,
  access: {
    ...openAccess,
    read: ({ req }) =>
      req.user?.email === 'blocked@frogbot.local' ? { id: { equals: req.user.id } } : true,
  },
  fields: [{ name: 'name', type: 'text' }],
};

const Companies: CollectionConfig = {
  slug: 'companies',
  admin: { useAsTitle: 'name' },
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }, mentionedInField({ admin: { position: 'sidebar' } })],
};

const Deals: CollectionConfig = {
  slug: 'deals',
  admin: { useAsTitle: 'name' },
  trash: true,
  versions: { drafts: { autosave: true } },
  access: {
    ...openAccess,
    read: ({ req }) => Boolean(req.user && req.user.email !== 'blocked@frogbot.local'),
  },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'notes', type: 'richText' },
    { name: 'summary', type: 'richText', localized: true },
    { name: 'secret', type: 'richText', access: { read: () => true } },
    { name: 'plain', type: 'richText', editor: lexicalEditor() },
    {
      name: 'sections',
      type: 'blocks',
      blocks: [{ slug: 'text', fields: [{ name: 'body', type: 'richText' }] }],
    },
    mentionedInField(),
  ],
};

const Tasks: CollectionConfig = {
  slug: 'tasks',
  admin: { useAsTitle: 'title' },
  access: openAccess,
  fields: [
    { name: 'title', type: 'text' },
    { name: 'body', type: 'richText' },
  ],
};

const Notes: CollectionConfig = {
  slug: 'notes',
  admin: { useAsTitle: 'title' },
  access: {
    ...openAccess,
    read: ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false),
  },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'owner', type: 'relationship', relationTo: 'users' },
    { name: 'body', type: 'richText' },
  ],
};

export default await buildTestConfig({
  ...(getCurrentDatabaseAdapter() === 'sqlite'
    ? {
        db: sqliteAdapter({
          client: {
            url: process.env.SQLITE_URL || process.env.DATABASE_URL || 'file:./test-payload.db',
          },
          transactionOptions: {},
        }),
      }
    : {}),
  editor: lexicalEditor({
    features: ({ defaultFeatures }) => [
      ...defaultFeatures,
      MentionFeature({
        agents: ['assistant'] as AgentSlug[],
        relationTo: ['users', 'companies', 'deals'],
      }),
    ],
  }),
  admin: { user: 'users' },
  localization: { defaultLocale: 'en', locales: ['en', 'es'] },
  collections: [Users, Companies, Deals, Tasks, Notes],
  plugins: [
    commentsPlugin({ collections: ['deals'] }),
    notificationsPlugin(),
    mentionsPlugin({ overrides: { access: { delete: isAna, update: isAna } } }),
  ],
});
