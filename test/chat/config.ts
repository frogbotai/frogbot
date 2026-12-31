import { createFigma } from '@frogbotai/piece-figma';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import type { CollectionConfig, Tool, Where } from 'frogbot';
import { general } from 'frogbot/agents';
import { question, todoTools } from 'frogbot/tools';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import {
  agentSlug,
  approvedCalls,
  approverAgentSlug,
  attachedBuilderAgentSlug,
  boardsSlug,
  builderAgentSlug,
  buildGate,
  buildSignals,
  chatsSlug,
  compactorAgentSlug,
  coordinatorAgentSlug,
  lookupCalls,
  memberName,
  modelPort,
  notesSlug,
  questionAgentSlug,
  readerAccessCalls,
  readerAgentSlug,
  readerHandlerRuns,
  readerHandlerSlug,
  readerScheduleSlug,
  refunderName,
  threaderAgentSlug,
  unavailableTopic,
  usersSlug,
  vaultAgentSlug,
  viewerAgentSlug,
  waiterAgentSlug,
} from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

const lookupInput = z.object({ topic: z.string() });

const lookup: Tool<typeof lookupInput, string> = {
  slug: 'lookup',
  description: 'Look up a topic.',
  inputSchema: lookupInput,
  execute: ({ topic }) => {
    lookupCalls.push(topic);

    if (topic === unavailableTopic) throw new Error(`No results for ${topic}.`);

    return `Found ${topic}.`;
  },
};

const ticketInput = z.object({ ticket: z.string() });

const closeTicket: Tool<typeof ticketInput, string> = {
  slug: 'close_ticket',
  description: 'Close a ticket.',
  inputSchema: ticketInput,
  approval: 'ask',
  execute: ({ ticket }) => {
    approvedCalls.push({ tool: 'close_ticket', input: { ticket } });

    return `Closed ${ticket}.`;
  },
};

const deleteTicket: Tool<typeof ticketInput, string> = {
  slug: 'delete_ticket',
  description: 'Delete a ticket.',
  inputSchema: ticketInput,
  approval: () => ({ mode: 'required', reason: 'Deleting cannot be undone.' }),
  execute: ({ ticket }) => {
    approvedCalls.push({ tool: 'delete_ticket', input: { ticket } });

    return `Deleted ${ticket}.`;
  },
};

const refundTicket: Tool<typeof ticketInput, string> = {
  slug: 'refund_ticket',
  description: 'Refund a ticket.',
  inputSchema: ticketInput,
  approval: 'ask',
  access: ({ req }) => (req.user as { name?: string } | null)?.name === refunderName,
  execute: ({ ticket }) => {
    approvedCalls.push({ tool: 'refund_ticket', input: { ticket } });

    return `Refunded ${ticket}.`;
  },
};

const buildInput = z.object({ fail: z.boolean().optional() });

const runBuild: Tool<typeof buildInput, string> = {
  slug: 'run_build',
  description: 'Run the build.',
  inputSchema: buildInput,
  maxOutput: { lines: 1 },
  execute: async ({ fail }, ctx) => {
    buildGate.started?.();
    ctx.output?.('line 1\n');
    ctx.output?.('line 2\n');
    await buildGate.hold;
    buildSignals.push(ctx.req.signal?.aborted ?? false);

    if (fail) throw new Error('Build failed.');

    return 'Build passed.\nAll green.';
  },
};

const waitInput = z.object({ ms: z.number(), heartbeat: z.boolean().optional() });

const wait: Tool<typeof waitInput, string> = {
  slug: 'wait',
  description: 'Wait, optionally sending heartbeats.',
  inputSchema: waitInput,
  execute: async ({ ms, heartbeat }, ctx) => {
    const timer = heartbeat ? setInterval(() => ctx.heartbeat?.(), 200) : undefined;

    try {
      await new Promise<void>((resolve, reject) => {
        const done = setTimeout(resolve, ms);

        ctx.abortSignal?.addEventListener('abort', () => {
          clearTimeout(done);
          reject(new Error('Stopped.'));
        });
      });
    } finally {
      clearInterval(timer);
    }

    return `Waited ${ms} ms.`;
  },
};

const approvedWait: Tool<typeof waitInput, string> = {
  ...wait,
  slug: 'approved_wait',
  description: 'Wait once a person approves, optionally sending heartbeats.',
  approval: 'ask',
};

const Chats: CollectionConfig = {
  slug: chatsSlug,
  chat: true,
  access: {
    read: ({ req }) => {
      if (!req.user) return false;

      const ownOrShared: Where = {
        or: [{ user: { equals: req.user.id } }, { sharedWith: { contains: req.user.id } }],
      };

      return ownOrShared;
    },
  },
  fields: [{ name: 'sharedWith', type: 'relationship', relationTo: usersSlug, hasMany: true }],
};

const Notes: CollectionConfig = {
  slug: notesSlug,
  access: { read: ({ req }) => (req.user as { name?: string } | null)?.name === memberName },
  fields: [{ name: 'text', type: 'text' }],
};

const Boards: CollectionConfig = {
  slug: boardsSlug,
  fields: [
    { name: 'chat', type: 'relationship', relationTo: chatsSlug },
    { name: 'assets', type: 'relationship', relationTo: 'frogbot-chat-assets', hasMany: true },
    { name: 'content', type: 'json' },
  ],
};

const notesInput = z.object({});

const readNotes: Tool<typeof notesInput, string> = {
  slug: 'read_notes',
  description: 'Read the members-only notes.',
  inputSchema: notesInput,
  execute: async (_input, ctx) => {
    const { docs } = await ctx.req.frogbot.find({
      collection: notesSlug,
      depth: 0,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    return docs.map((doc) => String((doc as { text?: string }).text)).join(', ');
  },
  sources: async (_result, ctx) => {
    const { docs } = await ctx.req.frogbot.find({
      collection: notesSlug,
      depth: 0,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    return docs.map(({ id }) => ({ collection: notesSlug, id, title: 'Members notes' }));
  },
};

const readNotesApproved: Tool<typeof notesInput, string> = {
  ...readNotes,
  slug: 'read_notes_approved',
  description: 'Read the members-only notes once approved.',
  approval: 'ask',
};

const showFileInput = z.object({ pointer: z.string() });

const showFile: Tool<typeof showFileInput, { pointer: string; shown: true }> = {
  slug: 'show_file',
  description: 'Show a saved file.',
  inputSchema: showFileInput,
  execute: ({ pointer }) => ({ pointer, shown: true }),
  modelOutput: ({ pointer }) => ({ text: `Showing ${pointer}.`, files: [pointer] }),
};

const figma = createFigma({ auth: { accessToken: 'figma-int' } });

const generalAgent = general({ tools: [...todoTools] });

export const generalAgentSlug = generalAgent.slug;
export const wildcardAgentSlug = 'wildcard';

export default await buildTestConfig({
  collections: [Users, Chats, Notes, Boards],
  ai: {
    defaultModel: 'test/gpt-4.1-mini',
    compaction: { keep: 200 },
    chat: { asks: { depth: 1 } },
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [
          { id: 'gpt-4.1-mini', mode: 'chat' },
          { id: 'small-window', mode: 'chat', limit: { context: 4_000 } },
          {
            id: 'thinker',
            mode: 'chat',
            reasoningOptions: [{ type: 'effort', values: ['low', 'high'] }],
          },
          { id: 'writer', mode: 'chat', reasoningOptions: [{ type: 'effort', values: ['max'] }] },
          { id: 'reasoner', mode: 'chat', reasoning: true },
          { id: 'us.anthropic.claude-opus-5-5', mode: 'chat' },
          { id: 'us.openai.gpt-6.1-sol', mode: 'chat' },
          { id: 'text-only', mode: 'chat', modalities: { input: ['text'], output: ['text'] } },
          {
            id: 'media',
            mode: 'chat',
            modalities: { input: ['text', 'image', 'audio', 'video', 'pdf'], output: ['text'] },
          },
        ],
      },
    },
  },
  agents: [
    {
      slug: agentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Help the user.',
      access: () => true,
      tools: [...todoTools],
    },
    {
      slug: questionAgentSlug,
      model: {
        default: 'test/gpt-4.1-mini',
        options: ['test/thinker', 'test/writer', 'test/reasoner', 'test/text-only', 'test/media'],
      },
      instructions: 'Ask before acting.',
      access: () => true,
      tools: [question, lookup],
    },
    {
      slug: wildcardAgentSlug,
      model: { default: 'test/gpt-4.1-mini', options: '*' },
      instructions: 'Help the user.',
      access: () => true,
      tools: [...todoTools],
    },
    {
      slug: approverAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Ask before changing tickets.',
      access: () => true,
      tools: [closeTicket, deleteTicket, refundTicket, question],
    },
    {
      slug: readerAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Summarise the notes.',
      access: ({ req }) => {
        readerAccessCalls.push(req.user?.id ?? null);

        return !!req.user;
      },
      tools: [readNotes, readNotesApproved],
      asks: [vaultAgentSlug],
      triggers: [
        {
          type: 'schedule',
          slug: readerScheduleSlug,
          schedule: { every: '1d' },
          prompt: 'Summarise the notes.',
        },
        {
          type: 'schedule',
          slug: readerHandlerSlug,
          schedule: { every: '1d' },
          handler: async ({ agent, req }) => {
            for (const opts of [{}, { overrideAccess: true }]) {
              try {
                await agent.generate({ prompt: 'Summarise the notes.', req, ...opts });
                readerHandlerRuns.push('ok');
              } catch (error) {
                readerHandlerRuns.push((error as { status?: number }).status ?? 'error');
              }
            }
          },
        },
      ],
    },
    {
      slug: compactorAgentSlug,
      model: 'test/small-window',
      instructions: 'Help the user.',
      access: () => true,
      tools: [lookup, question, closeTicket],
    },
    {
      slug: coordinatorAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Consult the other agents.',
      hidden: true,
      access: () => true,
      asks: [readerAgentSlug, vaultAgentSlug],
    },
    {
      slug: threaderAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Hand work to threads.',
      hidden: true,
      access: () => true,
      coordinator: { agents: [approverAgentSlug, vaultAgentSlug], maxActive: 2 },
    },
    {
      slug: vaultAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Guard the vault.',
      mode: 'subagent',
      access: () => false,
    },
    {
      slug: builderAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Run the build.',
      access: () => true,
      tools: [runBuild],
    },
    {
      slug: attachedBuilderAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Run the build.',
      access: () => true,
      stopOnDisconnect: true,
      tools: [runBuild],
    },
    {
      slug: waiterAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Wait.',
      access: () => true,
      turn: { idleTimeoutMs: 1_000, toolIdleTimeoutMs: 1_000 },
      tools: [wait, approvedWait],
    },
    {
      slug: viewerAgentSlug,
      model: 'test/media',
      instructions: 'Look at files.',
      hidden: true,
      access: () => true,
      tools: [showFile, figma.renderPreview],
    },
    generalAgent,
  ],
  plugins: [aiPolicyPlugin()],
});
