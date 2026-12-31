import { z } from 'zod';

import { THREAD_STATUSES } from '../../chat/turn/threadStatus.js';
import type { AnyTool, ToolSummaryCall } from '../../tools/types.js';
import type { AskTarget } from '../askAgent/tool.js';
import { messageThread } from './message.js';
import { listThreads, readThread } from './read.js';
import { startThread } from './start.js';
import type {
  ListThreadsResult,
  MessageThreadResult,
  ReadThreadResult,
  StartThreadResult,
} from './types.js';

export const START_THREAD_SLUG = 'start_thread';
export const LIST_THREADS_SLUG = 'list_threads';
export const READ_THREAD_SLUG = 'read_thread';
export const MESSAGE_THREAD_SLUG = 'message_thread';

/** The tools agent `coordinator` adds; no other tool may use these slugs. */
export const THREAD_TOOL_SLUGS: readonly string[] = [
  START_THREAD_SLUG,
  LIST_THREADS_SLUG,
  READ_THREAD_SLUG,
  MESSAGE_THREAD_SLUG,
];

const NO_DESCRIPTION = 'No description. Start it only when the person names it.';

const threadId = z
  .union([z.string(), z.number()])
  .describe('The `threadId` start_thread or list_threads returned.');

function count(n: number, noun: 'thread' | 'message') {
  return n === 1 ? `a ${noun}` : `${n} ${noun}s`;
}

function report(calls: ToolSummaryCall[], confirmed: number, words: string, action: string) {
  const failed = calls.filter(
    ({ output }) => output && typeof output === 'object' && 'error' in output,
  ).length;

  const missing = calls.length - confirmed - failed;

  if (failed === calls.length) {
    return failed === 1 ? `couldn’t ${action}` : `${failed} attempts to ${action} failed`;
  }

  return [
    confirmed && words,
    failed && `${failed} failed`,
    missing && `${missing} result${missing === 1 ? '' : 's'} unconfirmed`,
  ]
    .filter(Boolean)
    .join(', ');
}

function threadsSummary(verb: 'start' | 'check') {
  return ({
    calls,
  }: {
    calls: ToolSummaryCall<unknown, StartThreadResult | ReadThreadResult>[];
  }) => {
    const ids = calls.flatMap(({ output }) =>
      output && typeof output === 'object' && !('error' in output) && output.threadId != null
        ? [String(output.threadId)]
        : [],
    );

    return report(
      calls,
      ids.length,
      `${verb === 'start' ? 'started' : 'checked'} ${count(new Set(ids).size, 'thread')}`,
      `${verb} a thread`,
    );
  };
}

function listSummary({ calls }: { calls: ToolSummaryCall<unknown, ListThreadsResult>[] }) {
  const lists = calls.flatMap(({ output }) =>
    output && typeof output === 'object' && !('error' in output) && Array.isArray(output.threads)
      ? [output.threads.length]
      : [],
  );

  const words =
    lists.length > 1
      ? `listed threads ${lists.length} times`
      : lists[0]
        ? `listed ${count(lists[0], 'thread')}`
        : 'found no matching threads';

  return report(calls, lists.length, words, 'list threads');
}

function messageSummary({ calls }: { calls: ToolSummaryCall<unknown, MessageThreadResult>[] }) {
  const sent: string[] = [];
  const queued: string[] = [];

  for (const { output } of calls) {
    if (!output || typeof output !== 'object' || 'error' in output || output.threadId == null) {
      continue;
    }

    if (output.sent === 'started') sent.push(String(output.threadId));
    if (output.sent === 'queued') queued.push(String(output.threadId));
  }

  function messages(ids: string[]) {
    const targets = new Set(ids).size;

    return count(ids.length, 'message') + (targets > 1 ? ` to ${targets} threads` : '');
  }

  const words = [
    sent.length && `sent ${messages(sent)}`,
    queued.length && `queued ${messages(queued)}`,
  ]
    .filter(Boolean)
    .join(', ');

  return report(calls, sent.length + queued.length, words, 'send a message');
}

/** `start_thread`, listing `targets`: the agents a thread may run, as the run may use them. */
export function startThreadTool({
  targets,
}: {
  targets: readonly [AskTarget, ...AskTarget[]];
}): AnyTool {
  const lines = targets.map(
    ({ slug, name, description }) =>
      `- ${slug}${name && name !== slug ? ` (${name})` : ''}: ${description?.trim() || NO_DESCRIPTION}`,
  );

  return {
    slug: START_THREAD_SLUG,
    label: 'Start a thread',
    summary: threadsSummary('start'),
    description: [
      'Hand a longer job to another agent in a new thread, a chat of its own that works in the background while you carry on. It returns `threadId` at once, before the work is done.',
      'The thread sees only `prompt` and `context`, never this conversation, so put everything it needs in them.',
      'Check on it with read_thread, and send it more with message_thread. The person can open the thread and answer it too.',
      'A result with `error` means nothing started.',
      'Agents a thread can run:',
      ...lines,
    ].join('\n'),
    inputSchema: z.object({
      agent: z
        .string()
        .describe('The slug of the agent to run, exactly as the list above shows it.'),
      title: z.string().trim().min(1).max(80).describe('A short title for the thread.'),
      prompt: z
        .string()
        .min(1)
        .describe("The job. Put the person's exact words first, never paraphrased."),
      context: z.string().optional().describe('Anything else the thread needs.'),
    }),
    annotations: { readOnlyHint: false, openWorldHint: false },
    resumable: true,
    execute: startThread,
  };
}

/** `start_thread`, `list_threads`, `read_thread` and `message_thread`, for an agent with `coordinator`. */
export function threadTools({
  targets,
}: {
  targets: readonly [AskTarget, ...AskTarget[]];
}): AnyTool[] {
  return [
    startThreadTool({ targets }),
    {
      slug: LIST_THREADS_SLUG,
      label: 'List threads',
      summary: listSummary,
      description:
        "List this chat's threads, newest first, with each one's status: `blocked` (waiting on the person), `failed`, `working`, `done` or `stopped`.",
      inputSchema: z.object({
        status: z
          .array(z.enum(THREAD_STATUSES))
          .optional()
          .describe('Only threads with these statuses. Leave it out for all of them.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      resumable: true,
      execute: listThreads,
    },
    {
      slug: READ_THREAD_SLUG,
      label: 'Read a thread',
      summary: threadsSummary('check'),
      description:
        "Read one of this chat's threads: its status, its `turnId`, the final `answer` once it is no longer working, and the calls it waits on while it is blocked. The person answers those in the thread.",
      inputSchema: z.object({ threadId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      resumable: true,
      execute: readThread,
    },
    {
      slug: MESSAGE_THREAD_SLUG,
      label: 'Message a thread',
      summary: messageSummary,
      description: [
        "Send a message to one of this chat's threads. An idle thread starts working on it.",
        "`delivery: 'queue'` (the default) runs it after the thread's current turn; `'steer'` adds it to the turn that is running.",
        'Pass the `turnId` read_thread returned as `expectedTurnId` to send only if the thread is still on that turn. When it has moved on, the result has `error` and `currentTurnId`, and nothing was sent.',
      ].join('\n'),
      inputSchema: z.object({
        threadId,
        message: z.string().min(1).describe('What to tell the thread.'),
        delivery: z.enum(['queue', 'steer']).default('queue'),
        expectedTurnId: z.string().optional(),
      }),
      annotations: { readOnlyHint: false, openWorldHint: false },
      execute: messageThread,
    },
  ];
}
