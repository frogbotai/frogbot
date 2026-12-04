import { z } from 'zod';

import { frogbotError } from '../errors/catalog.js';
import type { Tool, ToolCtx } from './types.js';

export const TodoItem = z.object({
  content: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed']),
});

export type TodoItem = z.infer<typeof TodoItem>;

const writeTodosInput = z.object({ todos: z.array(TodoItem) });
const readTodosInput = z.object({});

function chat(ctx: ToolCtx): { id: number | string; slug: string } {
  const chat = ctx.req.frogbot.config.chat;
  if (!chat.enabled || ctx.agent.chatId === undefined) {
    throw frogbotError('request.rejected', {
      detail: 'Todo tools need chat persistence and a current chat.',
      hint: 'Call them during an agent chat turn, with chat enabled.',
    });
  }

  return { id: ctx.agent.chatId, slug: chat.chatsSlug };
}

export const write_todos: Tool<typeof writeTodosInput, void> = {
  component: '@frogbotai/ui/chat#TodoToolRender',
  ownRow: true,
  slug: 'write_todos',
  label: { en: 'Update to-dos' },
  summary: { en: 'updated the to-dos' },
  description:
    'Replace the full todo list for the current chat. Keep exactly one todo in progress at a time and mark completed work promptly.',
  inputSchema: writeTodosInput,
  async execute({ todos }, ctx) {
    const current = chat(ctx);

    await ctx.req.frogbot.update({
      collection: current.slug,
      id: current.id,
      data: { todos },
      req: ctx.req,
      overrideAccess: true,
    });
  },
};

export const read_todos: Tool<typeof readTodosInput, TodoItem[]> = {
  component: '@frogbotai/ui/chat#TodoToolRender',
  ownRow: true,
  slug: 'read_todos',
  label: { en: 'Read to-dos' },
  summary: { en: 'read the to-dos' },
  description: 'Read the full todo list for the current chat.',
  inputSchema: readTodosInput,
  async execute(_, ctx) {
    const current = chat(ctx);
    const document = (await ctx.req.frogbot.findByID({
      collection: current.slug,
      id: current.id,
      depth: 0,
      req: ctx.req,
      overrideAccess: true,
    })) as { todos?: TodoItem[] | null };

    return document.todos ?? [];
  },
};

export const todoTools = [write_todos, read_todos];
