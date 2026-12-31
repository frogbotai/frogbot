import type { UIMessage } from 'ai';
import { generateId } from 'ai';

import { chatOwnerId } from '../../chat/access/canWriteChat.js';
import type { TurnStart } from '../../chat/chatContext.js';
import type { ChatDocument } from '../../chat/findChat.js';
import { findActorUser } from '../../chat/turn/actor.js';
import { holdDrain } from '../../chat/turn/drain.js';
import { hostTurn, isRunningElsewhere } from '../../chat/turn/hostTurn.js';
import { messagesConfig } from '../../chat/turn/messages.js';
import { allClientTools } from '../../chat/turn/streamTurn.js';
import type { ThreadStatus } from '../../chat/turn/threadStatus.js';
import { threadStatus } from '../../chat/turn/threadStatus.js';
import type { TurnState } from '../../chat/turn/types.js';
import type { DocID } from '../../collections/config/types.js';
import type { ToolCtx } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { AgentInstance } from '../types.js';
import type { ThreadError } from './types.js';

export type ThreadChat = ChatDocument & {
  status?: ThreadStatus | null;
  lastOutcome?: 'completed' | 'failed' | 'stopped' | null;
  parentChat?: DocID | { id: DocID } | null;
};

/**
 * The chat a run is in, when it is a top-level chat of that run's agent and the person calling owns
 * it: the only chat whose threads a run may start, list, read or message. A thread runs as the
 * chat's owner, so anyone else, such as another author in a channel chat, gets none of this.
 */
export async function findThreadParent({
  req,
  chatId,
  agent,
}: {
  req: FrogBotRequest;
  chatId: DocID | undefined;
  agent: string;
}): Promise<ThreadChat | undefined> {
  if (chatId === undefined || !req.user) return undefined;

  const chat = await findChat({ req, id: chatId });
  const owner = chat && chatOwnerId(chat);

  return chat && !chat.kind && chat.agent === agent && String(owner) === String(req.user.id)
    ? chat
    : undefined;
}

/** `threadId` when it is a thread of the calling run's chat, as `findThreadParent` finds it. */
export async function findThread({
  ctx,
  threadId,
}: {
  ctx: ToolCtx;
  threadId: DocID;
}): Promise<ThreadChat | undefined> {
  const parentChat = await findThreadParent({
    req: ctx.req,
    chatId: ctx.agent.chatId,
    agent: ctx.agent.slug,
  });

  if (!parentChat) return undefined;

  const chat = await findChat({ req: ctx.req, id: threadId });
  const parent = chat?.parentChat;
  const parentOf = typeof parent === 'object' && parent !== null ? parent.id : parent;

  return chat?.kind === 'thread' && parentOf != null && String(parentOf) === String(parentChat.id)
    ? chat
    : undefined;
}

export function notFound(threadId: DocID): ThreadError {
  return {
    error: `Chat '${threadId}' is not a thread of this chat. Use a threadId from list_threads.`,
    code: 'thread.not-found',
  };
}

/** A thread's status as saved, or from its turn state when none is saved yet. */
export function savedStatus(chat: ThreadChat, state: TurnState): ThreadStatus {
  return chat.status ?? threadStatus({ state, lastOutcome: chat.lastOutcome });
}

/**
 * A request for the person who owns `chat`, loaded again by id and with no channel, so a thread
 * runs and is written as that person's own chat, from any surface its parent runs on. `undefined`
 * when that person no longer exists.
 */
export async function threadRequest({
  req,
  chat,
}: {
  req: FrogBotRequest;
  chat: ThreadChat;
}): Promise<FrogBotRequest | undefined> {
  const id = chatOwnerId(chat);
  const user = await findActorUser({
    frogbot: req.frogbot,
    user: id === null ? null : { collection: '', id },
  });

  if (user === undefined) return undefined;

  return req.frogbot.createRequest({
    user,
    ...(typeof req.locale === 'string' ? { locale: req.locale } : {}),
  });
}

const queues = new Map<string, Promise<unknown>>();

/**
 * Runs `work` after every earlier `work` with the same `key` in this process settles, so a check
 * and the write it guards, such as `maxActive` or `expectedTurnId`, hold for parallel tool calls.
 */
export async function oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(work);
  const settled = run.catch(() => {});

  queues.set(key, settled);

  try {
    return await run;
  } finally {
    if (queues.get(key) === settled) queues.delete(key);
  }
}

/** Runs a claimed thread turn with nobody streaming it, as a job when the app's turns are jobs. */
export function runThreadTurn({
  req,
  agent,
  context,
}: {
  req: FrogBotRequest;
  agent: AgentInstance;
  context: Extract<TurnStart, { status: 'ready' }>;
}): void {
  const run = async () => {
    const turn = await hostTurn({
      req,
      agent,
      claim: context.claim,
      uiMessages: context.uiMessages,
      selection: context.selection,
      clientTools: allClientTools(agent),
    }).catch((error: unknown) => {
      if (isRunningElsewhere(error)) return undefined;

      throw error;
    });

    await turn?.persistence;
  };

  holdDrain(
    run().catch((error: unknown) => {
      req.frogbot.logger.error(
        { err: error, chatId: context.chatId },
        "[frogbot] A thread's turn failed to run.",
      );
    }),
  );
}

export function textMessage({
  text,
  context,
  caller,
}: {
  text: string;
  context?: string;
  caller: string;
}): UIMessage {
  return {
    id: generateId(),
    role: 'user',
    parts: [
      { type: 'text', text },
      ...(context?.trim()
        ? [{ type: 'text' as const, text: `Context from agent '${caller}':\n${context}` }]
        : []),
    ],
  };
}

async function findChat({
  req,
  id,
}: {
  req: FrogBotRequest;
  id: DocID;
}): Promise<ThreadChat | undefined> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as ThreadChat | null;

  return chat ?? undefined;
}
