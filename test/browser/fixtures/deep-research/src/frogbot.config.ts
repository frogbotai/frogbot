import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { deepResearch, deepResearchPlugin, readResearch } from '@frogbotai/plugin-deep-research';
import { buildConfig } from 'frogbot';
import { documentArtifact } from 'frogbot/agents';
import { question } from 'frogbot/tools';

import {
  agentSlug,
  assetsSlug,
  chatsSlug,
  filesSlug,
  messagesSlug,
  modelPort,
  researchPort,
  runsSlug,
  sources,
  usersSlug,
} from '../shared';

const provider = (port: number, id: string) => ({
  type: 'openai-compatible' as const,
  baseUrl: `http://127.0.0.1:${port}/v1`,
  apiKey: 'browser-provider-key',
  models: [{ id, mode: 'chat' as const }],
});

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-deep-research-secret',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: { avatar: 'default', importMap: { autoGenerate: false } },
  collections: [
    { slug: usersSlug, auth: true, fields: [] },
    { slug: filesSlug, file: true, fields: [] },
  ],
  ai: {
    defaultModel: 'chat/chat',
    providers: { chat: provider(modelPort, 'chat'), research: provider(researchPort, 'research') },
  },
  agents: [
    {
      slug: agentSlug,
      model: 'chat/chat',
      instructions: 'Research.',
      artifacts: [documentArtifact],
      tools: [question, deepResearch, readResearch],
      access: ({ req }) => Boolean(req.user),
    },
  ],
  endpoints: [
    {
      path: '/browser/reset',
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        for (const collection of [
          runsSlug,
          assetsSlug,
          messagesSlug,
          chatsSlug,
          filesSlug,
        ] as const) {
          await req.frogbot.delete({ collection, where: {}, overrideAccess: true, req });
        }

        return Response.json({ reset: true });
      },
    },
  ],
  plugins: [
    deepResearchPlugin({
      model: 'research/research',
      breadth: 1,
      depth: 1,
      search: () => Promise.resolve({ web: { results: sources } }),
    }),
  ],
});
