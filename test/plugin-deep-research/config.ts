import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { deepResearch, deepResearchPlugin, readResearch } from '@frogbotai/plugin-deep-research';
import type { CollectionConfig, Tool } from 'frogbot';
import { question } from 'frogbot/tools';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import {
  agentSlug,
  filesSlug,
  modelPort,
  noFilesName,
  pagePort,
  racerSlug,
  searched,
  searchHooks,
  sibling,
} from './shared.js';

const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const Files: CollectionConfig = {
  slug: filesSlug,
  file: true,
  access: { create: ({ req }) => Boolean(req.user) && req.user?.name !== noFilesName },
  fields: [],
};

const Folders: CollectionConfig = {
  slug: 'folders',
  folders: true,
  access: {
    read: ({ req }) => (req.user ? { 'createdBy.value': { equals: req.user.id } } : false),
  },
  fields: [{ name: 'name', type: 'text', required: true }],
};

const slowLookup: Tool<z.ZodObject<Record<string, never>>, { ok: true }> = {
  slug: 'slow_lookup',
  description: 'A lookup that takes a while.',
  inputSchema: z.object({}),
  execute: async () => {
    await sibling.during?.();

    return { ok: true };
  },
};

const search = async ({ input }: { input: { query: string } }) => {
  searched.push(input.query);
  await searchHooks.before?.();

  return {
    web: {
      results: [
        {
          url: `http://127.0.0.1:${pagePort}/frogs`,
          title: 'All about frogs',
          description: 'Frogs jump.',
        },
        {
          url: `http://127.0.0.1:${pagePort}/missing`,
          title: 'Gone',
          description: 'Snippet kept.',
        },
      ],
    },
  };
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
  admin: { user: 'users' },
  collections: [Users, Files, Folders],
  ai: {
    defaultModel: 'test/chat',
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
      slug: agentSlug,
      model: 'test/chat',
      instructions: 'Research.',
      access: () => true,
      tools: [question, deepResearch, readResearch],
    },
    {
      slug: racerSlug,
      model: 'test/chat',
      instructions: 'Research while looking things up.',
      access: () => true,
      tools: [deepResearch, slowLookup],
    },
  ],
  plugins: [deepResearchPlugin({ search, breadth: 1, depth: 1, allowPrivateNetwork: true })],
});
