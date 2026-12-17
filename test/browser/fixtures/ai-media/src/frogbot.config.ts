import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { aiMediaPlugin, imageTools } from '@frogbotai/plugin-ai-media';
import { buildConfig } from 'frogbot';

import {
  agentSlug,
  assetsSlug,
  chatsSlug,
  imagePort,
  messagesSlug,
  modelPort,
  usersSlug,
} from '../shared';

const provider = (port: number, id: string, mode: 'chat' | 'image_generation') => ({
  type: 'openai-compatible' as const,
  baseUrl: `http://127.0.0.1:${port}/v1`,
  apiKey: 'browser-provider-key',
  models: [{ id, mode }],
});

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-ai-media-secret',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: { avatar: 'default', importMap: { autoGenerate: false } },
  collections: [{ slug: usersSlug, auth: true, fields: [] }],
  ai: {
    defaultModel: 'chat/chat',
    providers: {
      chat: provider(modelPort, 'chat', 'chat'),
      images: provider(imagePort, 'image', 'image_generation'),
    },
  },
  agents: [
    {
      slug: agentSlug,
      model: 'chat/chat',
      instructions: 'Design.',
      tools: [...imageTools({ models: ['images/image'] })],
      access: ({ req }) => Boolean(req.user),
    },
  ],
  endpoints: [
    {
      path: '/browser/reset',
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        for (const collection of [assetsSlug, messagesSlug, chatsSlug] as const) {
          await req.frogbot.delete({ collection, where: {}, overrideAccess: true, req });
        }

        return Response.json({ reset: true });
      },
    },
  ],
  plugins: [aiMediaPlugin()],
});
