import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { commentsPlugin } from '@frogbotai/plugin-comments';
import { mentionedInField, mentionsPlugin } from '@frogbotai/plugin-mentions';
import { notificationsPlugin } from '@frogbotai/plugin-notifications';
import { lexicalEditor, MentionFeature } from '@frogbotai/richtext-lexical';
import type { Access, AgentSlug, CatalogModelId, CollectionConfig, Tool } from 'frogbot';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { modelPort, notedDeals } from './shared.js';

const chatModel = 'test/chat' as CatalogModelId;

const ticketInput = z.object({ ticket: z.string() });

const closeTicket: Tool<typeof ticketInput, string> = {
  slug: 'close_ticket',
  description: 'Close a ticket.',
  inputSchema: ticketInput,
  approval: 'ask',
  execute: ({ ticket }) => `Closed ${ticket}.`,
};

const noteInput = z.object({ name: z.string() });

const noteDeal: Tool<typeof noteInput, string> = {
  slug: 'note_deal',
  description: 'Write a deal note.',
  inputSchema: noteInput,
  execute: async ({ name }, { req }) => {
    const deal = await req.frogbot.create({
      collection: 'deals',
      data: {
        _status: 'published',
        name,
        notes: {
          root: {
            children: [
              {
                children: [
                  {
                    chipId: `note-${name}`,
                    kind: 'agent',
                    label: 'Assistant',
                    type: 'mention',
                    value: 'assistant',
                    version: 1,
                  },
                ],
                direction: null,
                format: '',
                indent: 0,
                type: 'paragraph',
                version: 1,
              },
            ],
            direction: null,
            format: '',
            indent: 0,
            type: 'root',
            version: 1,
          },
        },
      },
      overrideAccess: false,
      req,
    });

    notedDeals.push(String(deal.id));

    return `Noted ${name}.`;
  },
};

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
  ai: {
    defaultModel: chatModel,
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'chat', mode: 'chat' }],
      },
    },
  },
  agents: [
    {
      slug: 'assistant',
      model: chatModel,
      instructions: 'Help the user.',
      profile: { name: 'Assistant' },
      access: ({ req }) => {
        const user = req.user as { apiKey?: { agents?: boolean }; email?: string } | null;

        return Boolean(
          user && user.email !== 'nobot@frogbot.local' && user.apiKey?.agents !== false,
        );
      },
      tools: [closeTicket, noteDeal],
    },
  ],
  localization: { defaultLocale: 'en', locales: ['en', 'es'] },
  collections: [Users, Companies, Deals, Tasks, Notes],
  plugins: [
    commentsPlugin({ collections: ['deals'] }),
    notificationsPlugin(),
    mentionsPlugin({ overrides: { access: { delete: isAna, update: isAna } } }),
  ],
});
