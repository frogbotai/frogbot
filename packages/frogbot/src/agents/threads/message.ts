import { resolveChatContext } from '../../chat/chatContext.js';
import { findTurn } from '../../chat/turn/state.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { ToolCtx } from '../../tools/types.js';
import { oneAtATime } from '../../utilities/oneAtATime.js';
import { assertAgentAccess } from '../service.js';
import { findThread, notFound, runThreadTurn, textMessage, threadRequest } from './chats.js';
import type { MessageThreadInput, MessageThreadResult } from './types.js';

/**
 * Sends `message` to a thread of the calling chat as its person would: an idle thread starts a
 * turn, a busy or blocked one gets it queued, or steered into the running turn. Messages to one
 * thread go one at a time in this process, so `expectedTurnId` holds for parallel calls.
 */
export function messageThread(
  input: MessageThreadInput,
  ctx: ToolCtx,
): Promise<MessageThreadResult> {
  return oneAtATime(`message:${String(input.threadId)}`, () => send(input, ctx));
}

async function send(
  { threadId, message, delivery = 'queue', expectedTurnId }: MessageThreadInput,
  ctx: ToolCtx,
): Promise<MessageThreadResult> {
  const { req } = ctx;
  const thread = await findThread({ ctx, threadId });
  const agent = thread?.agent ? req.frogbot.agents[thread.agent] : undefined;

  if (!thread || !agent) return notFound(threadId);

  if (expectedTurnId !== undefined) {
    const currentTurnId = (await findTurn({ req, chatId: thread.id }))?.attempt ?? null;

    if (currentTurnId !== expectedTurnId) {
      return {
        error: `Thread '${thread.id}' moved on to another turn since you read it. Read it again before you message it.`,
        code: 'thread.turn-changed',
        currentTurnId,
      };
    }
  }

  const threadReq = await threadRequest({ req, chat: thread });

  if (!threadReq) return { error: 'The person who owns this thread no longer exists.' };

  try {
    await assertAgentAccess({ req: threadReq, agent });

    const context = await resolveChatContext({
      req: threadReq,
      agentSlug: agent.slug,
      chatId: thread.id,
      incoming: [textMessage({ text: message, caller: ctx.agent.slug })],
      tools: agent.aiAgent.tools,
      delivery,
      via: 'code',
      kind: 'thread',
    });

    if (context.status === 'queued') return { threadId: thread.id, sent: 'queued' };

    runThreadTurn({ req: threadReq, agent, context });

    return { threadId: thread.id, sent: 'started' };
  } catch (error) {
    if (isFrogBotError(error) && error.code !== 'internal') return { error: error.message };

    req.frogbot.logger.error({ err: error, threadId }, '[frogbot] message_thread failed.');

    return { error: 'The message was not sent.' };
  }
}
