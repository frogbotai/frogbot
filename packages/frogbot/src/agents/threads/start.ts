import { resolveChatContext } from '../../chat/chatContext.js';
import { canRunLater } from '../../chat/turn/actor.js';
import { messagesConfig } from '../../chat/turn/messages.js';
import type { DocID } from '../../collections/config/types.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { ToolCtx } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { assertAgentAccess } from '../service.js';
import type { ThreadChat } from './chats.js';
import {
  findThreadParent,
  runThreadTurn,
  savedStatus,
  textMessage,
  threadRequest,
} from './chats.js';
import type { StartThreadInput, StartThreadResult } from './types.js';

/** How many threads of one chat may be working or blocked at once when `threads.maxActive` is unset. */
export const DEFAULT_MAX_ACTIVE_THREADS = 4;

const starting = new Map<string, Promise<unknown>>();

/**
 * Starts a thread and returns before its turn ends. Starts of one chat run one at a time in this
 * process, so `maxActive` holds for parallel calls. Every refusal comes back as `{ error }`.
 */
export async function startThread(
  input: StartThreadInput,
  ctx: ToolCtx,
): Promise<StartThreadResult> {
  const key = String(ctx.agent.chatId);
  const before = starting.get(key) ?? Promise.resolve();
  const run = before.then(() => start(input, ctx));
  const settled = run.catch(() => {});

  starting.set(key, settled);

  try {
    return await run;
  } catch (error) {
    if (!isFrogBotError(error)) {
      ctx.req.frogbot.logger.error(
        { err: error, agent: input.agent },
        '[frogbot] start_thread failed.',
      );
    }

    return {
      error:
        isFrogBotError(error) && error.code !== 'internal'
          ? error.message
          : 'The thread failed to start.',
    };
  } finally {
    if (starting.get(key) === settled) starting.delete(key);
  }
}

async function start(input: StartThreadInput, ctx: ToolCtx): Promise<StartThreadResult> {
  const { req } = ctx;
  const threads = req.frogbot.agents[ctx.agent.slug]?.config.threads;
  const target = threads?.agents.includes(input.agent)
    ? req.frogbot.agents[input.agent]
    : undefined;

  if (!threads || !target) {
    return {
      error: `You can't start a thread with agent '${input.agent}'. Use a slug from the start_thread tool's list.`,
    };
  }

  const parent = await findThreadParent({ req, chatId: ctx.agent.chatId, agent: ctx.agent.slug });

  if (!parent) return { error: "Threads start only from a person's own chat." };

  if (!canRunLater(req)) {
    return {
      error:
        "A thread runs after this request, and this sign-in can't run later. Do the work here instead.",
    };
  }

  const nonce = ctx.agent.toolCallId ? `thread:${ctx.agent.toolCallId}` : undefined;
  const started = nonce ? await findStarted({ req, parentId: parent.id, nonce }) : undefined;

  if (started) return started;

  if (!ctx.overrideAccess) await assertAgentAccess({ req, agent: target });

  const maxActive = threads.maxActive ?? DEFAULT_MAX_ACTIVE_THREADS;

  if ((await countActive({ req, parentId: parent.id })) >= maxActive) {
    return {
      error: `This chat already has ${maxActive} threads working or waiting on the person. Wait for one to finish, or read the blocked ones, before starting another.`,
      code: 'thread.limit',
    };
  }

  const threadReq = await threadRequest({ req, chat: parent });

  if (!threadReq) return { error: 'The person who owns this chat no longer exists.' };

  ctx.abortSignal?.throwIfAborted();

  const context = await resolveChatContext({
    req: threadReq,
    agentSlug: target.slug,
    incoming: [textMessage({ text: input.prompt, context: input.context, caller: ctx.agent.slug })],
    tools: target.aiAgent.tools,
    queue: false,
    via: 'code',
    parentChat: parent.id,
    kind: 'thread',
    title: input.title,
    ...(nonce ? { clientNonce: nonce } : {}),
  });

  if (context.status === 'ready') runThreadTurn({ req: threadReq, agent: target, context });

  return { threadId: context.chatId, status: 'working' };
}

async function findStarted({
  req,
  parentId,
  nonce,
}: {
  req: FrogBotRequest;
  parentId: DocID;
  nonce: string;
}): Promise<StartThreadResult | undefined> {
  const { chatsSlug, messagesSlug } = messagesConfig(req);
  const { docs } = await req.frogbot.find({
    collection: messagesSlug,
    where: {
      and: [
        { clientNonce: { equals: nonce } },
        { role: { equals: 'user' } },
        { 'chat.parentChat': { equals: parentId } },
      ],
    },
    limit: 1,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const chatId = (docs[0] as { chat?: DocID | { id: DocID } } | undefined)?.chat;
  const id = typeof chatId === 'object' ? chatId.id : chatId;

  if (id === undefined) return undefined;

  const chat = (await req.frogbot.findByID({
    collection: chatsSlug,
    id,
    depth: 0,
    disableErrors: true,
    trash: true,
    req,
    overrideAccess: true,
  })) as ThreadChat | null;

  return chat?.kind === 'thread'
    ? { threadId: chat.id, status: savedStatus(chat, 'running') }
    : undefined;
}

async function countActive({
  req,
  parentId,
}: {
  req: FrogBotRequest;
  parentId: DocID;
}): Promise<number> {
  const { totalDocs } = await req.frogbot.count({
    collection: messagesConfig(req).chatsSlug,
    where: {
      and: [
        { parentChat: { equals: parentId } },
        { kind: { equals: 'thread' } },
        { status: { in: ['working', 'blocked'] } },
      ],
    },
    req,
    overrideAccess: true,
  });

  return totalDocs;
}
