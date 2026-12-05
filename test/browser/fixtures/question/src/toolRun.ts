import type { Endpoint, UIMessage } from 'frogbot';
import type { AnyTool } from 'frogbot/internal';
import { write_todos } from 'frogbot/tools';
import { z } from 'zod';

import {
  agentSlug,
  chatsSlug,
  detailAgentSlugs,
  messagesSlug,
  toolRunPath,
  turnsSlug,
} from '../shared';

const urlInput = z.object({ url: z.string() });
const commandInput = z.object({ command: z.string() });
const queryInput = z.object({ query: z.string() });

const done = () => 'ok';

/** Tools whose calls the seeded tool-run chat shows. */
export const toolRunTools: AnyTool[] = [
  {
    slug: 'read_page',
    label: { en: 'Read page' },
    summary: ({ calls }: { calls: { input: { url: string } }[] }) =>
      calls.length === 1
        ? `read ${new URL(calls[0].input.url).hostname}`
        : `read ${calls.length} pages`,
    description: 'Read a web page',
    inputSchema: urlInput,
    execute: done,
  },
  {
    slug: 'run_command',
    label: { en: 'Run command' },
    summary: ({ calls }: { calls: unknown[] }) =>
      calls.length === 1 ? 'ran a command' : `ran ${calls.length} commands`,
    description: 'Run a shell command',
    inputSchema: commandInput,
    execute: done,
  },
  {
    slug: 'search_docs',
    label: { en: 'Search docs' },
    description: 'Search the docs',
    inputSchema: queryInput,
    execute: done,
  },
  {
    slug: 'deploy',
    label: { en: 'Deploy' },
    summary: { en: 'deployed' },
    description: 'Deploy an environment',
    inputSchema: z.object({ environment: z.string() }),
    approval: 'required',
    execute: done,
  },
  write_todos,
];

const call = (
  name: string,
  id: string,
  input: Record<string, unknown>,
  output: unknown = 'ok',
): UIMessage['parts'][number] => ({
  type: `tool-${name}`,
  toolCallId: id,
  state: 'output-available',
  input,
  output,
});

const messages: Array<Pick<UIMessage, 'id' | 'role' | 'parts'>> = [
  {
    id: 'run-user-1',
    role: 'user',
    parts: [{ type: 'text', text: 'Why did the staging deploy fail? Fix it and redeploy.' }],
  },
  {
    id: 'run-assistant-1',
    role: 'assistant',
    parts: [
      { type: 'step-start' },
      { type: 'reasoning', text: 'Start with the deploy log, then the runbook.', state: 'done' },
      call('read_page', 'run-1', { url: 'https://ci.example.com/deploys/812' }),
      call('read_page', 'run-2', { url: 'https://ci.example.com/deploys/812/log' }),
      call('run_command', 'run-3', { command: 'git log -3 --oneline' }, 'a1b2c3 bump cache key'),
      call('search_docs', 'run-4', { query: 'stale build cache' }),
      call('search_docs', 'run-5', { query: 'cache key rotation' }),
      call('read_page', 'run-6', { url: 'https://docs.example.com/runbooks/cache' }),
      {
        type: 'tool-run_command',
        toolCallId: 'run-7',
        state: 'output-error',
        input: { command: 'rm -rf /var/cache/build' },
        errorText: 'rm: /var/cache/build: Permission denied',
      },
      {
        type: 'reasoning',
        text: 'The cache is owned by the CI user. Clear it through CI.',
        state: 'done',
      },
      call('run_command', 'run-8', { command: 'ci cache clear staging' }, 'Cleared 2.1 GB'),
      {
        type: 'text',
        text: 'The deploy failed because the build cache still held the old lockfile. I cleared it through CI, since the cache directory is owned by the CI user.',
        state: 'done',
      },
      { type: 'step-start' },
      call(
        'write_todos',
        'run-9',
        {
          todos: [
            { content: 'Clear the staging build cache', status: 'completed' },
            { content: 'Redeploy staging', status: 'in_progress' },
            { content: 'Rotate the cache key in CI', status: 'pending' },
          ],
        },
        null,
      ),
      { type: 'text', text: 'Redeploying staging now.', state: 'done' },
      {
        type: 'tool-deploy',
        toolCallId: 'run-10',
        state: 'approval-requested',
        input: { environment: 'staging' },
        approval: { id: 'approval-run-10' },
      },
    ],
  },
];

/**
 * Creates a chat whose reply ran several reads, commands, a failed command, a to-do card and a
 * call waiting for approval. `?approval=0` leaves the approval out, so the composer shows, and
 * `?detail=verbose` or `?detail=focus` gives the chat to an agent with that `chat.detail`.
 */
export const toolRunEndpoint: Endpoint = {
  path: toolRunPath,
  method: 'post',
  handler: async (req) => {
    if (!req.user) return new Response(null, { status: 401 });

    const search = new URL(req.url ?? 'http://localhost').searchParams;
    const approval = search.get('approval') !== '0';
    const detail = search.get('detail');

    const agent = detail === 'verbose' || detail === 'focus' ? detailAgentSlugs[detail] : agentSlug;

    const chat = await req.frogbot.create({
      collection: chatsSlug,
      data: { title: 'Staging deploy', user: req.user.id, agent },
      overrideAccess: true,
      req,
    });

    for (const message of messages) {
      const parts = approval
        ? message.parts
        : message.parts.filter((part) => part.type !== 'tool-deploy');

      await req.frogbot.create({
        collection: messagesSlug,
        data: { ...message, parts, chat: chat.id },
        overrideAccess: true,
        req,
      });
    }

    await req.frogbot.create({
      collection: turnsSlug,
      data: { id: String(chat.id), state: approval ? 'awaiting' : 'idle' },
      overrideAccess: true,
      req,
    });

    return Response.json({ chatId: chat.id });
  },
};
