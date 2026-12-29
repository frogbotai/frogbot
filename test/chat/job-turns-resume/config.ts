import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { agentSlug, chatsSlug, modelPort, usersSlug } from '../shared.js';
import { runCommand, slowTask } from './tools.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

export default await buildTestConfig({
  jobs: { deleteJobOnComplete: false },
  collections: [Users, { slug: chatsSlug, chat: true, fields: [] }],
  ai: {
    defaultModel: 'test/thinker',
    turn: { job: true },
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'thinker', mode: 'chat' }],
      },
    },
  },
  agents: [
    {
      slug: agentSlug,
      instructions: 'Help the user.',
      access: () => true,
      tools: [slowTask, runCommand],
    },
  ],
});
