import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { rolesPlugin } from '@frogbotai/plugin-roles';
import type { CollectionConfig, Plugin, Tool } from 'frogbot';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { testPort } from '../__helpers/shared/testPorts.js';

export const agentSlug = 'api-key-policy';

export const toolAgentSlug = 'api-key-tools';

export const upstreamPort = testPort(3999);

export const spendUpstreamPort = testPort(3981);

export const addTenant: Plugin = (config) => ({
  ...config,
  collections: config.collections.map((collection) =>
    collection.slug === 'credentials'
      ? { ...collection, fields: [...collection.fields, { name: 'tenant', type: 'text' as const }] }
      : collection,
  ),
});

const Accounts: CollectionConfig = {
  slug: 'accounts',
  auth: true,
  access: openAccess,
  fields: [{ name: 'roles', type: 'select', hasMany: true, options: ['admin', 'member'] }],
};

const lookupInput = z.object({ topic: z.string() });

const lookup: Tool<typeof lookupInput, string> = {
  slug: 'lookup',
  description: 'Look up a topic.',
  inputSchema: lookupInput,
  execute: ({ topic }) => `Found ${topic}.`,
};

export default await buildTestConfig({
  collections: [Accounts, { slug: 'chats', chat: true, fields: [] }],
  ai: {
    providers: {
      openai: { apiKey: 'test-key', models: ['gpt-6.1-sol', 'gpt-5.6-terra', 'gpt-6-sol'] },
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: 'test-key',
        models: [
          { id: 'allowed', mode: 'chat', cost: { input: 1, output: 2 } },
          { id: 'blocked', mode: 'chat', cost: { input: 1, output: 2 } },
        ],
      },
      spend: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${spendUpstreamPort}/v1`,
        apiKey: 'test-key',
        models: [
          { id: 'priced', mode: 'chat', cost: { input: 1, output: 2 } },
          { id: 'other', mode: 'chat', cost: { input: 1, output: 2 } },
        ],
      },
    },
  },
  agents: [
    {
      slug: agentSlug,
      model: { default: 'test/blocked', options: ['test/allowed'] },
      instructions: 'Reply with exactly: ok',
      access: () => true,
    },
    {
      slug: toolAgentSlug,
      model: { default: 'test/blocked', options: ['test/allowed'] },
      instructions: 'Look things up.',
      access: () => true,
      tools: [lookup],
    },
  ],
  plugins: [
    aiPolicyPlugin({ authCollection: 'accounts' }),
    rolesPlugin(),
    apiKeysPlugin({
      authCollection: 'accounts',
      tokenPrefix: 'test',
      headerNames: ['x-service-key'],
      overrides: {
        slug: 'credentials',
        fields: ({ defaultFields }) => [...defaultFields, { name: 'environment', type: 'text' }],
      },
    }),
    addTenant,
  ],
});
