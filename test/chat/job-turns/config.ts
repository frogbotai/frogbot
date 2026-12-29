import type { CollectionConfig, Tool } from 'frogbot';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { agentSlug, chatsSlug, memberName, modelPort, notesSlug, usersSlug } from '../shared.js';

/** Like `support`, but its own `turn.job: false` keeps its turns in the request. */
export const inlineAgentSlug = 'inline';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const Notes: CollectionConfig = {
  slug: notesSlug,
  access: { read: ({ req }) => (req.user as { name?: string } | null)?.name === memberName },
  fields: [{ name: 'text', type: 'text' }],
};

const noInput = z.object({});

const readNotes: Tool<typeof noInput, string> = {
  slug: 'read_notes',
  description: 'Read the members-only notes.',
  inputSchema: noInput,
  execute: async (_input, ctx) => {
    const { docs } = await ctx.req.frogbot.find({
      collection: notesSlug,
      depth: 0,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    return docs.map((doc) => String((doc as { text?: string }).text)).join(', ');
  },
};

const ticketInput = z.object({ ticket: z.string() });

const closeTicket: Tool<typeof ticketInput, string> = {
  slug: 'close_ticket',
  description: 'Close a ticket.',
  inputSchema: ticketInput,
  approval: 'ask',
  execute: ({ ticket }) => `Closed ${ticket}.`,
};

export default await buildTestConfig({
  jobs: { deleteJobOnComplete: false },
  collections: [Users, Notes, { slug: chatsSlug, chat: true, fields: [] }],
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
      tools: [readNotes, closeTicket],
    },
    {
      slug: inlineAgentSlug,
      instructions: 'Help the user.',
      access: () => true,
      tools: [readNotes],
      turn: { job: false },
    },
  ],
});
