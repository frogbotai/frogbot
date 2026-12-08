import { chatModesPlugin } from '@frogbotai/plugin-chat-modes';
import type { CollectionConfig, Tool } from 'frogbot';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { agentSlug, modelPort, otherAgentSlug, toolRuns } from './shared.js';

const Users: CollectionConfig = { slug: 'users', auth: true, access: openAccess, fields: [] };

const fileInput = z.object({ path: z.string() });

function fileTool(slug: string, approval?: Tool['approval']): Tool<typeof fileInput, string> {
  return {
    slug,
    description: `${slug} a file.`,
    inputSchema: fileInput,
    ...(approval ? { approval } : {}),
    execute: (input, ctx) => {
      toolRuns.push({ tool: slug, ...(ctx.mode ? { mode: ctx.mode } : {}) });

      return `${slug} ${input.path}`;
    },
  };
}

export default await buildTestConfig({
  collections: [Users, { slug: 'chats', chat: true, fields: [] }],
  ai: {
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'gpt-4.1-mini', mode: 'chat' }],
      },
    },
  },
  agents: [
    {
      slug: agentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Change files.',
      access: () => true,
      tools: [
        fileTool('read_file'),
        fileTool('write_file', 'ask'),
        fileTool('delete_file', 'required'),
      ],
    },
    {
      slug: otherAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Change files.',
      access: () => true,
      tools: [fileTool('write_file')],
    },
  ],
  plugins: [chatModesPlugin({ planTools: ['read_file'], agents: [agentSlug] })],
});
