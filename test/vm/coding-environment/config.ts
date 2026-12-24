import type { AgentConfig, CollectionConfig } from 'frogbot';
import { codingTools } from 'frogbot/tools';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { picked, usersSlug, vm } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

const Chats: CollectionConfig = { slug: 'chats', chat: true, access: openAccess, fields: [] };

const agent = (slug: string, environment?: AgentConfig['environment']): AgentConfig => ({
  slug,
  instructions: 'Help.',
  tools: [...codingTools()],
  ...(environment ? { environment } : {}),
});

export default await buildTestConfig({
  collections: [Users, Chats],
  ai: {
    providers: { openai: { apiKey: 'test-key' } },
    defaultModel: 'openai/gpt-5.5',
  },
  agents: [
    agent('coder', 'node-web'),
    agent('picker', () => picked.value as string),
    agent('plain'),
  ],
  vm,
});
