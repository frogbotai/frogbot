import { compactedHistory, isCompactionPart } from '../../chat/compaction/history.js';
import { finalText } from '../../chat/finalText.js';
import { messagesToUIMessages } from '../../chat/messagesToUIMessages.js';
import {
  findTurnMessage,
  getPendingCalls,
  loadChatHistory,
  messagesConfig,
} from '../../chat/turn/messages.js';
import { findTurn } from '../../chat/turn/state.js';
import type { ThreadStatus } from '../../chat/turn/threadStatus.js';
import type { ToolCtx } from '../../tools/types.js';
import type { ThreadChat } from './chats.js';
import { findThread, findThreadParent, notFound, savedStatus } from './chats.js';
import type { ListThreadsResult, ReadThreadResult, ThreadSummary } from './types.js';

export async function listThreads(
  { status }: { status?: ThreadStatus[] },
  ctx: ToolCtx,
): Promise<ListThreadsResult> {
  const { req } = ctx;
  const parent = await findThreadParent({ req, chatId: ctx.agent.chatId, agent: ctx.agent.slug });

  if (!parent) return { threads: [] };

  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).chatsSlug,
    where: {
      and: [
        { parentChat: { equals: parent.id } },
        { kind: { equals: 'thread' } },
        ...(status?.length ? [{ status: { in: status } }] : []),
      ],
    },
    sort: ['-createdAt', '-id'],
    pagination: false,
    depth: 0,
    select: { title: true, agent: true, status: true, lastOutcome: true },
    req,
    overrideAccess: true,
  });

  return {
    threads: (docs as ThreadChat[]).map((chat): ThreadSummary => ({
      threadId: chat.id,
      title: chat.title ?? '',
      agent: chat.agent ?? '',
      status: savedStatus(chat, 'idle'),
    })),
  };
}

export async function readThread(
  { threadId }: { threadId: ThreadChat['id'] },
  ctx: ToolCtx,
): Promise<ReadThreadResult> {
  const { req } = ctx;
  const thread = await findThread({ ctx, threadId });

  if (!thread) return notFound(threadId);

  const [turn, message] = await Promise.all([
    findTurn({ req, chatId: thread.id }),
    findTurnMessage({ req, chatId: thread.id }),
  ]);

  const status = savedStatus(thread, turn?.state ?? 'idle');
  let reply = message && messagesToUIMessages([message])[0];

  if (
    status === 'done' &&
    reply?.parts.length === 1 &&
    isCompactionPart(reply.parts[0]) &&
    reply.parts[0].data.reason === 'manual' &&
    reply.parts[0].data.status === 'completed'
  ) {
    const history = await loadChatHistory({
      req,
      chatId: thread.id,
      tools: req.frogbot.agents[thread.agent ?? '']?.aiAgent.tools ?? {},
    });

    reply = compactedHistory(history).messages.at(-1);
  }

  const answer = status !== 'working' && reply?.role === 'assistant' ? finalText(reply) : '';

  const pending =
    status === 'blocked' && message
      ? getPendingCalls({ message, chatId: thread.id, agentSlug: thread.agent ?? '' }).map(
          ({ toolCallId, toolName, input, approval }) => ({
            toolCallId,
            toolName,
            input,
            ...(approval ? { approval } : {}),
          }),
        )
      : [];

  return {
    threadId: thread.id,
    status,
    turnId: turn?.attempt ?? null,
    ...(answer ? { answer } : {}),
    ...(pending.length > 0 ? { pending } : {}),
  };
}
