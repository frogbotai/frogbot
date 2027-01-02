import { z } from 'zod';

import { THREAD_STATUSES } from '../../chat/turn/threadStatus.js';
import type { AnyTool } from '../../tools/types.js';
import type { AskTarget } from '../askAgent/tool.js';
import { messageThread } from './message.js';
import { listThreads, readThread } from './read.js';
import { startThread } from './start.js';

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
    description: [
      'Hand a longer job to another agent in a new thread, a chat of its own that works in the background while you carry on. It returns `threadId` at once, before the work is done.',
      'The thread sees only `prompt` and `context`, never this conversation, so put everything it needs in them.',
      "Its result comes to this chat by itself when it ends, so don't check whether it is done. Send it more with message_thread. The person can open the thread and answer it too.",
      'For two jobs, start two threads, each with only its own job.',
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
        .describe(
          "Only this thread's job, in the person's exact words where they describe it. Leave out jobs for other threads and any request to start threads.",
        ),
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
