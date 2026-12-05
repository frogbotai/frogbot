import type { FrogBotInstance } from 'frogbot';

import { agentSlug, usersSlug } from './harness.js';

export type Person = { id: number | string; collection: string };

type LocalAPI = {
  create: (args: Record<string, unknown>) => Promise<{ id: number | string }>;
  update: (args: Record<string, unknown>) => Promise<unknown>;
  createRequest: (args: { user: Person }) => Promise<unknown>;
  agents: Record<string, { streamMessage: (args: Record<string, unknown>) => Promise<unknown> }>;
};

type ToolLike = {
  slug: string;
  execute: (input: Record<string, unknown>, ctx: unknown) => Promise<string> | string;
};

const password = 'frogbot-test-password';

export const text = (value: string) => [{ type: 'text', text: value }];

/** Local API helpers for one chat search app; `app` returns the instance booted last. */
export function chatSearchHelpers(app: () => FrogBotInstance) {
  let sequence = 0;

  const local = () => app() as unknown as LocalAPI;

  function toolsOf(slug: string): ToolLike[] {
    const agent = app().config.agents?.find((candidate) => candidate.slug === slug);

    return (agent?.tools ?? []) as unknown as ToolLike[];
  }

  async function run(
    tool: 'chat_search' | 'chat_read',
    input: Record<string, unknown>,
    as: Person,
    chatId?: number | string,
  ): Promise<string> {
    const found = toolsOf(agentSlug).find(({ slug }) => slug === tool)!;
    const req = await local().createRequest({ user: as });

    return found.execute(input, {
      req,
      agent: { slug: agentSlug, runId: `run-${++sequence}`, ...(chatId ? { chatId } : {}) },
      overrideAccess: false,
    });
  }

  async function createUser(email: string): Promise<Person> {
    const user = await local().create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    return { ...user, collection: usersSlug };
  }

  async function createChat(
    user: Person,
    title: string,
    createdAt?: string,
    lastMessageAt?: string,
    agent = agentSlug,
  ) {
    const chat = await local().create({
      collection: 'chats',
      data: {
        user: user.id,
        title,
        agent,
        ...(createdAt ? { createdAt } : {}),
        ...(lastMessageAt ? { lastMessageAt } : {}),
      },
      overrideAccess: true,
    });

    return chat.id;
  }

  async function addMessage(
    chat: number | string,
    role: 'user' | 'assistant',
    parts: unknown[],
    createdAt?: string,
    status?: 'active' | 'queued',
  ) {
    const id = `m-${++sequence}`;

    await local().create({
      collection: 'messages',
      data: {
        id,
        chat,
        role,
        parts,
        ...(createdAt ? { createdAt } : {}),
        ...(status ? { status } : {}),
      },
      overrideAccess: true,
    });

    return id;
  }

  async function runJobs(): Promise<void> {
    await app().jobs.run({ queue: 'frogbot', limit: 100, overrideAccess: true });
  }

  return { local, toolsOf, run, createUser, createChat, addMessage, runJobs };
}
