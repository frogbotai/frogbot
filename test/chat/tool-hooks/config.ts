import type { AgentHooks, CollectionConfig, Plugin, Tool } from 'frogbot';
import { question } from 'frogbot/tools';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { chatsSlug, modelPort, usersSlug } from '../shared.js';
import { control, hookedAgentSlug, hookLog, modeLog, toolRuns, turnLog } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

const ticketInput = z.object({ ticket: z.string() });

function ticketTool(slug: string, approval?: Tool['approval']): Tool<typeof ticketInput, string> {
  return {
    slug,
    description: `${slug} a ticket.`,
    inputSchema: ticketInput,
    ...(approval ? { approval } : {}),
    execute: (input, ctx) => {
      toolRuns.push({ tool: slug, input, mode: ctx.mode, chat: ctx.chat });

      return `${slug} ${input.ticket}: secret-123`;
    },
  };
}

function traced(source: string): AgentHooks {
  const trace = (hook: string) => {
    if (control.trace) hookLog.push(`${hook}:${source}`);
  };

  return {
    transformToolInput: [
      () => {
        trace('transformToolInput');
      },
    ],
    beforeToolCall: [
      () => {
        trace('beforeToolCall');
      },
    ],
    afterToolCall: [
      () => {
        trace('afterToolCall');
      },
    ],
  };
}

const hooksPlugin: Plugin = (config) => {
  const own = traced('plugin');

  return {
    ...config,
    hooks: {
      ...config.hooks,
      transformToolInput: [
        ...(config.hooks?.transformToolInput ?? []),
        ...(own.transformToolInput ?? []),
      ],
      beforeToolCall: [...(config.hooks?.beforeToolCall ?? []), ...(own.beforeToolCall ?? [])],
      afterToolCall: [...(config.hooks?.afterToolCall ?? []), ...(own.afterToolCall ?? [])],
    },
  };
};

const countInput = z.object({ n: z.string().transform(Number) });

const count: Tool<typeof countInput, string> = {
  slug: 'count',
  description: 'Count to n.',
  inputSchema: countInput,
  approval: 'ask',
  execute: (input) => {
    toolRuns.push({ tool: 'count', input });

    return `Counted to ${input.n}.`;
  },
};

const searchInput = z.object({ limit: z.number().max(5) });

const search: Tool<typeof searchInput, string> = {
  slug: 'search',
  description: 'Search tickets.',
  inputSchema: searchInput,
  execute: (input) => {
    toolRuns.push({ tool: 'search', input });

    return `Found ${input.limit}.`;
  },
};

const lookup: Tool<typeof ticketInput, string> = {
  slug: 'lookup',
  description: 'Look up a ticket.',
  inputSchema: ticketInput,
  access: ({ mode, chat }) => {
    modeLog.push({ at: 'access', mode, chat });

    return true;
  },
  approval: ({ mode, chat }) => {
    modeLog.push({ at: 'approval', mode, chat });

    return false;
  },
  execute: (input, ctx) => {
    toolRuns.push({ tool: 'lookup', input, mode: ctx.mode, chat: ctx.chat });

    return `Ticket ${input.ticket} is open.`;
  },
};

const agentTrace = traced('agent');

export default await buildTestConfig({
  collections: [Users, { slug: chatsSlug, chat: true, fields: [] }],
  hooks: traced('config'),
  ai: {
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'gpt-4.1-mini', mode: 'chat' }],
      },
    },
    chat: {
      modes: [
        { value: 'plan', label: 'Plan' },
        { value: 'build', label: 'Build', icon: 'bolt' },
      ],
    },
  },
  agents: [
    {
      slug: hookedAgentSlug,
      model: 'test/gpt-4.1-mini',
      instructions: 'Handle tickets.',
      access: () => true,
      tools: [
        ticketTool('note'),
        ticketTool('close_ticket', 'ask'),
        ticketTool('delete_ticket', 'required'),
        count,
        search,
        lookup,
        question,
      ],
      hooks: {
        transformToolInput: [
          ...(agentTrace.transformToolInput ?? []),
          ({ input, mode }) => {
            if (control.transformThrows) throw new Error('transform-secret-boom');

            if (!control.upperCase && (!control.upperCaseIn || control.upperCaseIn !== mode)) {
              return undefined;
            }

            const { ticket } = input as { ticket: string };

            return { ticket: ticket.toUpperCase() };
          },
          (args) => control.transform?.(args),
        ],
        beforeToolCall: [
          ...(agentTrace.beforeToolCall ?? []),
          (args) => control.decide?.(args),
          (args) => control.decideLater?.(args),
        ],
        afterToolCall: [...(agentTrace.afterToolCall ?? []), (args) => control.after?.(args)],
        beforeTurn: [
          ({ turnId, mode }) => {
            turnLog.push({ hook: 'beforeTurn', turnId, ...(mode ? { mode } : {}) });

            return control.context ? { context: control.context } : undefined;
          },
        ],
        afterTurn: [
          ({ turnId, outcome, message, mode }) => {
            turnLog.push({
              hook: 'afterTurn',
              turnId,
              outcome,
              ...(mode ? { mode } : {}),
              ...(message ? { parts: message.parts.length } : {}),
            });
          },
        ],
      },
    },
  ],
  plugins: [hooksPlugin],
});
