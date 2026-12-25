import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { auditLogPlugin } from '@frogbotai/plugin-audit-log';
import type { Access, CollectionConfig } from 'frogbot';
import { recordTools } from 'frogbot/tools';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../__helpers/shared/db/dbAdapters.js';
import {
  accountsSlug,
  agentSlug,
  chatsSlug,
  databasePath,
  dealsSlug,
  switches,
  usersSlug,
} from './shared.js';

const isEditor: Access = ({ req }) => (req.user as { role?: string } | null)?.role === 'editor';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'role', type: 'select', options: ['editor', 'viewer'], required: true }],
};

const fields: CollectionConfig['fields'] = [
  { name: 'title', type: 'text', required: true },
  { name: 'closeDate', type: 'date', label: { en: 'Expected close' } },
  {
    name: 'stage',
    type: 'select',
    options: [
      { label: 'Qualified', value: 'qualified' },
      { label: 'Proposal', value: 'proposal' },
      { label: 'Won', value: 'won' },
    ],
    access: { update: () => !switches.lockStage },
  },
  { name: 'notes', type: 'textarea' },
  {
    name: 'amount',
    type: 'number',
    access: { read: () => !switches.hideAmount },
    validate: (value: unknown) =>
      !switches.failValidation || `Amount ${String(value)} is over the limit.`,
  },
  { name: 'tags', type: 'select', hasMany: true, options: ['hot', 'cold'] },
  { name: 'contact', type: 'group', fields: [{ name: 'name', type: 'text' }] },
  { name: 'summary', type: 'text', localized: true },
  { name: 'owner', type: 'text' },
];

const hooks: CollectionConfig['hooks'] = {
  beforeChange: [
    ({ data }) => {
      if (switches.failHook) throw new Error('The deal hook refused this save.');

      return data;
    },
  ],
};

const Deals: CollectionConfig = {
  slug: dealsSlug,
  admin: { useAsTitle: 'title' },
  versions: { drafts: true },
  access: {
    read: () => (switches.readOwner ? { owner: { equals: switches.readOwner } } : true),
    create: isEditor,
    update: isEditor,
    delete: isEditor,
  },
  hooks,
  fields,
};

const Accounts: CollectionConfig = {
  slug: accountsSlug,
  admin: { useAsTitle: 'title' },
  access: { read: () => true, create: isEditor, update: isEditor, delete: isEditor },
  fields,
};

export const dealTools = recordTools({ collections: [dealsSlug, accountsSlug], approval: false });

const db =
  getCurrentDatabaseAdapter() === 'sqlite'
    ? sqliteAdapter({ client: { url: `file:${databasePath}` }, transactionOptions: {} })
    : undefined;

export default await buildTestConfig({
  collections: [Users, { slug: chatsSlug, chat: true, fields: [] }, Deals, Accounts],
  localization: { locales: ['en', 'es'], defaultLocale: 'en', fallback: true },
  ...(db && { db }),
  ai: {
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'test-key',
        models: [{ id: 'chat', mode: 'chat' }],
      },
    },
  },
  agents: [
    { slug: agentSlug, model: 'test/chat', instructions: 'Close deals.', tools: [...dealTools] },
  ],
  plugins: [auditLogPlugin({ collections: [dealsSlug] })],
});
