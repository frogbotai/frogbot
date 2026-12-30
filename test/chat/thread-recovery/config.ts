import { z } from 'zod';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { chatsSlug, modelPort, usersSlug } from '../shared.js';

const lookUp = {
  slug: 'look_up',
  description: 'Looks up a release.',
  inputSchema: z.object({}),
  execute: () => Promise.resolve('0.47'),
};

export default await buildTestConfig({
  collections: [
    {
      slug: usersSlug,
      auth: true,
      access: openAccess,
      fields: [{ name: 'suspended', type: 'checkbox' }],
    },
    { slug: chatsSlug, chat: true, fields: [] },
  ],
  ai: {
    defaultModel: 'test/small-window',
    turn: { job: true },
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'small-window', mode: 'chat', limit: { context: 100_000 } }],
      },
    },
  },
  agents: [
    {
      slug: 'coordinator',
      instructions: 'Coordinate.',
      access: ({ req }) => (req.user as { suspended?: boolean } | null)?.suspended !== true,
      threads: { agents: ['worker'] },
    },
    { slug: 'worker', instructions: 'Verify.', tools: [lookUp] },
  ],
});
