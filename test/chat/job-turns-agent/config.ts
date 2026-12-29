import type { CollectionConfig, Tool } from 'frogbot';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { agentSlug, chatsSlug, modelPort, usersSlug } from '../shared.js';

/** The one agent whose own `turn.job: true` runs its turns as jobs while the app's switch is off. */
export const jobAgentSlug = 'jobber';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

const noInput = z.object({});

const ping: Tool<typeof noInput, string> = {
  slug: 'ping',
  description: 'Ping.',
  inputSchema: noInput,
  execute: () => 'pong',
};

export default await buildTestConfig({
  jobs: { deleteJobOnComplete: false },
  collections: [Users, { slug: chatsSlug, chat: true, fields: [] }],
  ai: {
    defaultModel: 'test/thinker',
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
    { slug: agentSlug, instructions: 'Help the user.', access: () => true, tools: [ping] },
    {
      slug: jobAgentSlug,
      instructions: 'Help the user.',
      access: () => true,
      tools: [ping],
      turn: { job: true },
    },
  ],
});
