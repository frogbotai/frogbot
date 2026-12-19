import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { Access, CollectionConfig, FieldAccess } from 'frogbot';
import { recordTools } from 'frogbot/tools';
import { APIError } from 'payload';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import type { RecordUser } from './frogbot-types.js';
import {
  agentSlug,
  databasePath,
  dealsSlug,
  notesSlug,
  postsSlug,
  tasksSlug,
  usersSlug,
} from './shared.js';

function userOf(req: { user?: unknown }): RecordUser | null {
  return (req.user as RecordUser | null | undefined) ?? null;
}

const sameTeam: Access = ({ req }) => {
  const user = userOf(req);

  return user ? { team: { equals: user.team } } : false;
};

const editorOfTeam: Access = (args) =>
  userOf(args.req)?.role === 'editor' ? sameTeam(args) : false;

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [
    { name: 'role', type: 'select', options: ['editor', 'viewer'], required: true },
    { name: 'team', type: 'text', required: true },
  ],
};

const Tasks: CollectionConfig = {
  slug: tasksSlug,
  admin: { useAsTitle: 'title' },
  access: { read: sameTeam, create: editorOfTeam, update: editorOfTeam, delete: editorOfTeam },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'status', type: 'select', options: ['open', 'done', 'late', 'old'] },
    { name: 'budget', type: 'number', access: { update: () => false } },
    { name: 'team', type: 'text', required: true },
    { name: 'secret', type: 'text', access: { read: () => false } },
    {
      type: 'tabs',
      tabs: [
        { label: 'Plan', fields: [{ name: 'owner', type: 'relationship', relationTo: usersSlug }] },
        { name: 'details', fields: [{ name: 'notes', type: 'textarea' }] },
      ],
    },
    {
      name: 'steps',
      type: 'blocks',
      blocks: [{ slug: 'check', fields: [{ name: 'done', type: 'checkbox' }] }],
    },
  ],
};

const readOnlyForAll: FieldAccess = ({ req }) => req.operation === 'read';

const Notes: CollectionConfig = {
  slug: notesSlug,
  trash: true,
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'reviewedBy', type: 'text', access: { read: readOnlyForAll, update: readOnlyForAll } },
  ],
};

const isEditor: Access = ({ req }) => userOf(req)?.role === 'editor';

const editorOrPublished: Access = (args) => isEditor(args) || { _status: { equals: 'published' } };

const Posts: CollectionConfig = {
  slug: postsSlug,
  admin: { useAsTitle: 'title' },
  versions: { drafts: true },
  access: { read: editorOrPublished, create: isEditor, update: isEditor, delete: isEditor },
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'sections',
      type: 'blocks',
      blocks: [{ slug: 'text', fields: [{ name: 'body', type: 'text' }] }],
    },
  ],
};

function weekday(value: unknown): unknown {
  if (typeof value !== 'string') return value;

  const date = new Date(value);
  const shift = { 0: 1, 6: 2 }[date.getUTCDay()] ?? 0;

  date.setUTCDate(date.getUTCDate() + shift);

  return date.toISOString();
}

const Deals: CollectionConfig = {
  slug: dealsSlug,
  admin: { useAsTitle: 'title' },
  access: { read: sameTeam, create: editorOfTeam, update: editorOfTeam, delete: editorOfTeam },
  hooks: {
    beforeChange: [
      ({ data, originalDoc }) => {
        if (originalDoc?.locked) throw new APIError('This deal is locked.', 403, null, true);

        return data;
      },
    ],
    afterChange: [
      async ({ doc, operation, req }) => {
        if (operation === 'update' && doc.mirror) {
          await req.payload.update({
            collection: dealsSlug,
            id: doc.mirror as number,
            data: { note: `Mirrored from ${doc.title}` },
            req,
            overrideAccess: true,
          });
        }

        return doc;
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'team', type: 'text', required: true },
    { name: 'closeDate', type: 'date', hooks: { beforeChange: [({ value }) => weekday(value)] } },
    {
      name: 'stage',
      type: 'select',
      options: [
        { label: 'Qualified', value: 'qualified' },
        { label: 'Proposal', value: 'proposal' },
      ],
    },
    { name: 'note', type: 'text' },
    { name: 'won', type: 'checkbox' },
    { name: 'owner', type: 'relationship', relationTo: usersSlug },
    { name: 'internal', type: 'text', hidden: true },
    {
      name: 'amount',
      type: 'number',
      access: { read: ({ req }) => userOf(req)?.role === 'editor' },
    },
    { name: 'terms', type: 'group', fields: [{ name: 'months', type: 'number' }] },
    { name: 'mirror', type: 'relationship', relationTo: dealsSlug },
    { name: 'locked', type: 'checkbox' },
  ],
};

export const taskTools = recordTools({ collections: [tasksSlug] });
export const noteTools = recordTools({ collections: [notesSlug] });
export const postTools = recordTools({ collections: [postsSlug] });
export const dealTools = recordTools({ collections: [dealsSlug] });

export default await buildTestConfig({
  collections: [Users, Tasks, Notes, Posts, Deals],
  db: sqliteAdapter({ client: { url: `file:${databasePath}` }, transactionOptions: {} }),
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
    {
      slug: agentSlug,
      model: 'test/chat',
      instructions: 'Work with the team tasks.',
      tools: [...taskTools],
    },
  ],
});
