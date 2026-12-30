import type { ToolSet, UIMessage } from 'ai';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import type { AgentSelection } from '../agents/types.js';
import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { relationID } from '../utilities/relationID.js';
import type { ChannelChatAccess } from './channelAccess.js';
import type { ChatKind } from './collections/chats.js';
import { SENT_MESSAGES } from './collections/messages.js';
import type { ChatDocument } from './findChat.js';
import { findWritableChat } from './findChat.js';
import { placeholderChatTitle } from './title.js';
import { actorFromRequest, canRunLater } from './turn/actor.js';
import {
  findTurnMessage,
  getPendingCalls,
  isToolPart,
  loadChatHistory,
  messagesConfig,
  type ToolPart,
  type TurnMessageDocument,
} from './turn/messages.js';
import { deliverThreadNotices, isSameActor } from './turn/queue.js';
import { findGoverningSelection, selectionData } from './turn/selection.js';
import { settleCall } from './turn/settle.js';
import { claimTurn, releaseTurn } from './turn/state.js';
import { resetThreadWakes } from './turn/threadWakes.js';
import type { MessageDelivery, TurnActor, TurnClaim } from './turn/types.js';

export type TurnStart =
  | {
      status: 'ready';
      chatId: DocID;
      uiMessages: UIMessage[];
      claim: TurnClaim;
      selection: AgentSelection;
    }
  | { status: 'queued'; chatId: DocID; messageId: string; delivery: MessageDelivery };

export type ResolveChatContextProps = {
  req: FrogBotRequest;
  agentSlug: string;
  chatId?: DocID;
  incoming: UIMessage[];
  selection?: AgentSelection;
  tools: ToolSet;
  channelAccess?: ChannelChatAccess;
  delivery?: MessageDelivery;
  queue?: boolean;
  /** `code` when server code sends the messages, not a person in a client. */
  via?: TurnActor['via'];
  /** Stored on a chat this call creates. */
  autoApprove?: boolean;
  /** Stored on a chat this call creates: the chat whose run started it. */
  parentChat?: DocID;
  /** Stored on a chat this call creates: why server code started it. */
  kind?: ChatKind;
  /** Stored on a chat this call creates, in place of a placeholder from its first message. */
  title?: string;
  /** Stored on the sent message, so `findSentMessage` finds a retry of this send. */
  clientNonce?: string;
};

export async function resolveChatContext({
  req,
  agentSlug,
  chatId,
  incoming,
  selection = {},
  tools,
  channelAccess,
  delivery = 'queue',
  queue = true,
  via,
  autoApprove,
  parentChat,
  kind,
  title,
  clientNonce,
}: ResolveChatContextProps): Promise<TurnStart> {
  const newMessages = chatId !== undefined ? incoming.slice(-1) : incoming;
  const last = newMessages.at(-1);

  if (!last) {
    throw frogbotError('request.invalid', 'At least one user message is required');
  }

  if (last.role === 'assistant' && chatId !== undefined) {
    const chat = await findWritableChat({ req, agentSlug, chatId, channelAccess });

    assertSameKind({ chat, kind });

    return resumeChat({ req, agentSlug, chat, message: last, tools });
  }

  if (newMessages.some((message) => message.role !== 'user')) {
    throw frogbotError('request.invalid', 'Only user messages can be submitted');
  }

  const chat =
    chatId === undefined
      ? undefined
      : await findWritableChat({ req, agentSlug, chatId, channelAccess });

  if (chat) assertSameKind({ chat, kind });

  const resolvedChatId = chat
    ? chat.id
    : await createChat({
        req,
        agentSlug,
        messages: newMessages,
        autoApprove,
        parentChat,
        kind,
        title,
      });

  const claim = await claimTurn({ req, chatId: resolvedChatId, from: 'idle' });

  if (!claim) {
    if (!queue) {
      throw frogbotError('turn.in-progress', 'This chat already has a turn in progress.');
    }

    if (!canRunLater(req)) {
      throw frogbotError('turn.in-progress', {
        detail:
          "This chat already has a turn in progress, and a message sent with an API key or a custom sign-in can't wait for it.",
        hint: 'Wait for the turn to finish, then send the message again.',
      });
    }

    await persistIncoming({
      req,
      chatId: resolvedChatId,
      messages: [last],
      selection,
      delivery,
      via,
      clientNonce,
    });

    if (via !== 'code') await resetThreadWakes({ req, chatId: resolvedChatId });

    return { status: 'queued', chatId: resolvedChatId, messageId: last.id, delivery };
  }

  try {
    if (via !== 'code') await deliverThreadNotices({ req, chatId: resolvedChatId });

    await persistIncoming({
      req,
      chatId: resolvedChatId,
      messages: newMessages,
      selection,
      via,
      clientNonce,
    });

    if (via !== 'code') await resetThreadWakes({ req, chatId: resolvedChatId });

    const uiMessages = await loadChatHistory({ req, chatId: resolvedChatId, tools });

    if (chat && !chat.title?.trim()) {
      await savePlaceholderTitle({ req, chatId: resolvedChatId, history: uiMessages });
    }

    return { status: 'ready', chatId: resolvedChatId, uiMessages, claim, selection };
  } catch (error) {
    await releaseTurn({ req, claim, state: 'idle' });

    throw error;
  }
}

/**
 * The message this caller already sent with `clientNonce`, the sender's id for one send that stays
 * the same on every retry of it. A retry answers with that message's turn instead of editing it.
 */
export async function findSentMessage({
  req,
  agentSlug,
  chatId,
  clientNonce,
}: Pick<ResolveChatContextProps, 'req' | 'agentSlug' | 'chatId'> & {
  clientNonce: string;
}): Promise<TurnMessageDocument | undefined> {
  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: {
      and: [
        { clientNonce: { equals: clientNonce } },
        { role: { equals: 'user' } },
        { 'chat.agent': { equals: agentSlug } },
        ...(chatId === undefined ? [] : [{ chat: { equals: chatId } }]),
      ],
    },
    limit: 10,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const actor = actorFromRequest(req);
  const sent = (docs as TurnMessageDocument[]).find((doc) => isSameActor(doc.author, actor));

  if (!sent) return undefined;

  await findWritableChat({ req, agentSlug, chatId: relationID(sent.chat)! });

  return sent;
}

function assertSameKind({ chat, kind }: { chat: ChatDocument; kind?: ChatKind }): void {
  if ((chat.kind ?? undefined) === kind) return;
  if (chat.kind === 'thread' && kind === undefined) return;

  throw frogbotError(
    'turn.not-found',
    chat.kind === 'consult'
      ? `Chat '${chat.id}' is a consult another chat's run started, so only that run can continue it. Branch it into a new chat to keep going, unless its agent is mode 'subagent'.`
      : `Chat '${chat.id}' is ${chat.kind === 'thread' ? 'a thread' : "a person's chat"}, not a ${kind}, so a ${kind} can't continue it.`,
  );
}

async function createChat({
  req,
  agentSlug,
  messages,
  autoApprove,
  parentChat,
  kind,
  title: given,
}: Pick<
  ResolveChatContextProps,
  'req' | 'agentSlug' | 'autoApprove' | 'parentChat' | 'kind' | 'title'
> & {
  messages: UIMessage[];
}): Promise<DocID> {
  const title = given?.trim() || placeholderChatTitle(messages);

  const chat = await req.frogbot.create({
    collection: messagesConfig(req).chatsSlug,
    data: {
      user: req.user?.id ?? null,
      agent: agentSlug,
      lastMessageAt: new Date().toISOString(),
      ...(title ? { title } : {}),
      ...(autoApprove ? { autoApprove } : {}),
      ...(parentChat !== undefined ? { parentChat } : {}),
      ...(kind ? { kind } : {}),
    },
    req,
    overrideAccess: true,
  });

  return chat.id;
}

async function savePlaceholderTitle({
  req,
  chatId,
  history,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  history: UIMessage[];
}): Promise<void> {
  if (history.some((message) => message.role === 'assistant')) return;

  const title = placeholderChatTitle(history);

  if (!title) return;

  try {
    await req.frogbot.update({
      collection: messagesConfig(req).chatsSlug,
      id: chatId,
      data: { title },
      req,
      overrideAccess: true,
    });
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, chatId },
      '[frogbot] Failed to save placeholder chat title',
    );
  }
}

async function persistIncoming({
  req,
  chatId,
  messages,
  selection,
  delivery,
  via,
  clientNonce,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  messages: UIMessage[];
  selection: AgentSelection;
  delivery?: MessageDelivery;
  via?: TurnActor['via'];
  clientNonce?: string;
}): Promise<void> {
  const { chatsSlug, messagesSlug } = messagesConfig(req);
  const overrideAccess = true;
  const author = actorFromRequest(req, { via });

  const transactionReq = toPayloadRequest(req);
  const ownsTransaction = await initTransaction(transactionReq);

  try {
    for (const message of messages) {
      const existing = (
        await req.frogbot.find({
          collection: messagesSlug,
          where: { and: [{ id: { equals: message.id } }, { chat: { equals: chatId } }] },
          limit: 1,
          pagination: false,
          depth: 0,
          req,
          overrideAccess,
        })
      ).docs[0];

      if (existing && delivery) {
        throw frogbotError(
          'turn.in-progress',
          `Message '${message.id}' cannot be edited while this chat has a turn in progress.`,
        );
      }

      if (existing && (existing.role !== 'user' || existing.status === 'queued')) {
        throw frogbotError('request.invalid', `Message '${message.id}' cannot be edited.`);
      }

      if (existing) {
        await req.frogbot.update({
          collection: messagesSlug,
          id: existing.id,
          data: {
            parts: message.parts,
            metadata: message.metadata,
            ...selectionData(selection),
            ...(clientNonce ? { clientNonce } : {}),
          },
          req,
          overrideAccess,
        });

        await req.frogbot.delete({
          collection: messagesSlug,
          where: {
            and: [
              { chat: { equals: chatId } },
              { createdAt: { greater_than: existing.createdAt } },
              SENT_MESSAGES,
            ],
          },
          req,
          overrideAccess,
        });

        continue;
      }

      await req.frogbot.create({
        collection: messagesSlug,
        data: {
          id: message.id,
          chat: chatId,
          role: message.role,
          parts: message.parts,
          metadata: message.metadata,
          ...selectionData(selection),
          author,
          ...(clientNonce && message === messages.at(-1) ? { clientNonce } : {}),
          ...(delivery ? { status: 'queued', delivery } : {}),
        },
        req,
        overrideAccess,
      });
    }

    await req.frogbot.update({
      collection: chatsSlug,
      id: chatId,
      data: { lastMessageAt: new Date().toISOString() },
      req,
      overrideAccess,
    });

    if (ownsTransaction) await commitTransaction(transactionReq);
  } catch (error) {
    if (ownsTransaction) await killTransaction(transactionReq);

    throw error;
  }
}

type AnsweredPart = Extract<ToolPart, { state: 'output-available' | 'approval-responded' }>;

function isAnswered(part: UIMessage['parts'][number]): part is AnsweredPart {
  return (
    isToolPart(part) && (part.state === 'output-available' || part.state === 'approval-responded')
  );
}

async function resumeChat({
  req,
  agentSlug,
  chat,
  message,
  tools,
}: {
  req: FrogBotRequest;
  agentSlug: string;
  chat: ChatDocument;
  message: UIMessage;
  tools: ToolSet;
}): Promise<TurnStart> {
  const turnMessage = await findTurnMessage({ req, chatId: chat.id });

  if (!turnMessage || turnMessage.id !== message.id) {
    throw frogbotError('turn.not-awaiting', 'This message is not awaiting input.');
  }

  const submitted = message.parts.filter(isAnswered);

  if (submitted.length === 0) {
    throw frogbotError('request.invalid', 'Submit a tool output or approval for a pending call.');
  }

  const pending = new Set(
    getPendingCalls({ message: turnMessage, chatId: chat.id, agentSlug }).map(
      ({ toolCallId }) => toolCallId,
    ),
  );

  const answers = submitted.filter(({ toolCallId }) => pending.has(toolCallId));

  if (answers.length === 0) {
    throw frogbotError('turn.already-settled', 'This call has already been answered.');
  }

  let allSettled = false;

  for (const part of answers) {
    if (
      part.state === 'approval-responded' &&
      !part.approval.approved &&
      !part.approval.reason?.trim()
    ) {
      throw frogbotError('request.invalid', {
        detail: 'A denial sent with the chat needs a reason.',
        hint: 'Add `approval.reason`, or deny through `POST /api/agents/<slug>/chats/<chatId>/settle`, which ends the turn.',
      });
    }
  }

  for (const part of answers) {
    const outcome =
      part.state === 'approval-responded'
        ? { approved: part.approval.approved, reason: part.approval.reason }
        : { output: part.output };

    const settlement = await settleCall({
      req,
      agentSlug,
      chat,
      toolCallId: part.toolCallId,
      outcome,
      actor: actorFromRequest(req),
    });

    if (settlement.status === 'already-settled') {
      throw frogbotError('turn.already-settled', 'This call has already been answered.');
    }

    allSettled = settlement.allSettled;
  }

  if (!allSettled) {
    throw frogbotError(
      'turn.pending-calls',
      'Other calls in this step are still waiting for input.',
    );
  }

  const claim = await claimTurn({ req, chatId: chat.id, from: 'awaiting' });

  if (!claim) throw frogbotError('turn.in-progress', 'This turn is already continuing.');

  try {
    const uiMessages = await loadChatHistory({ req, chatId: chat.id, tools });
    const selection = await findGoverningSelection({ req, chatId: chat.id });

    return { status: 'ready', chatId: chat.id, uiMessages, claim, selection };
  } catch (error) {
    await releaseTurn({ req, claim, state: 'awaiting' });

    throw error;
  }
}
