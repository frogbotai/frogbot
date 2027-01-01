import { environmentsPlugin } from '@frogbotai/plugin-environments';
import { smolvmAdapter } from '@frogbotai/vm-smolvm';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

const Users: CollectionConfig = { slug: 'users', auth: true, access: openAccess, fields: [] };

const Chats: CollectionConfig = {
  slug: 'chats',
  chat: true,
  access: openAccess,
  fields: [{ name: 'environmentKey', type: 'text' }],
};

export default await buildTestConfig({
  collections: [Users, Chats],
  ai: { providers: { openai: { apiKey: 'test-key' } }, defaultModel: 'openai/gpt-5.5' },
  agents: [
    {
      slug: 'coder',
      instructions: 'Help.',
      environment: async ({ req, chatId }) => {
        const chat = await req.frogbot.findByID({
          collection: 'chats',
          id: chatId,
          req,
          overrideAccess: false,
        });

        return typeof chat?.environmentKey === 'string' ? chat.environmentKey : 'shell';
      },
    },
  ],
  plugins: [
    environmentsPlugin({
      saved: true,
      environments: [
        {
          name: 'shell',
          image: 'buildpack-deps:bookworm-scm',
          workdir: '/workspace',
          network: { agent: 'none' },
        },
      ],
    }),
  ],
  vm: smolvmAdapter({ url: process.env.SMOLVM_URL ?? 'http://127.0.0.1:8080' }),
});
