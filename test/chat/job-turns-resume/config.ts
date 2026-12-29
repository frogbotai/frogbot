import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { agentSlug, chatsSlug, messagesSlug, modelPort, usersSlug } from '../shared.js';
import { deployCommand, quickLookup, runCommand, slowTask, work } from './tools.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const Messages: CollectionConfig = {
  slug: messagesSlug,
  message: true,
  fields: [],
  hooks: {
    beforeChange: [
      async ({ data, operation }) => {
        if (operation === 'create' && data?.role === 'assistant' && work.blockNextReplySave) {
          work.blockNextReplySave = false;
          work.saveBlocked = true;
          await work.saveGate.opened;
        }

        return data;
      },
    ],
  },
};

export default await buildTestConfig({
  jobs: { deleteJobOnComplete: false },
  collections: [Users, Messages, { slug: chatsSlug, chat: true, fields: [] }],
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
      tools: [slowTask, runCommand, quickLookup, deployCommand],
    },
  ],
});
