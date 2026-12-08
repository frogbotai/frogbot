import type { UIMessage } from 'ai';
import { commitTransaction, initTransaction, killTransaction } from 'payload';

import { TURN_CONTEXT_FIELD } from '../agents/context/store.js';
import type { AgentSelection } from '../agents/types.js';
import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import { readGrantOffer } from '../tools/approval.js';
import type { FrogBotRequest } from '../types/request.js';
import type { ChannelChatAccess } from './channelAccess.js';
import type { ChatKind } from './collections/chats.js';
import type { ChatDocument } from './findChat.js';
import { findWritableChat } from './findChat.js';
import { placeholderChatTitle } from './title.js';
import { actorFromRequest } from './turn/actor.js';
import {
  findTurnMessage,
  getPendingCalls,
  isToolPart,
  loadChatHistory,
  messagesConfig,
} from './turn/messages.js';
import { findGoverningSelection, saveGoverningMode, selectionData } from './turn/selection.js';
import type { ApprovalScope } from './turn/settle.js';
import { settleCall } from './turn/settle.js';
import { claimTurn, releaseTurn } from './turn/state.js';
import type { MessageDelivery, TurnActor, TurnClaim } from './turn/types.js';

export type ChatContext =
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
  tools: unknown;
  channelAccess?: ChannelChatAccess;
  delivery?: MessageDelivery;
  queue?: boolean;
  /** `code` when server code sends the messages, not a person in a client. */
  via?: TurnActor['via'];
  /** Stored on a chat this call creates. */
  autoApprove?: boolean;
  /** How far each approval in the chat's last message reaches, by tool call id. Default: `once`. */
  approvalScopes?: Record<string, ApprovalScope>;
  /** Stored on a chat this call creates: the chat whose run started it. */
  parentChat?: DocID;
  /** Stored on a chat this call creates: why server code started it. */
  kind?: ChatKind;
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
  approvalScopes,
  parentChat,
  kind,
}: ResolveChatContextProps): Promise<ChatContext> {
  const newMessages = chatId !== undefined ? incoming.slice(-1) : incoming;
  const last = newMessages.at(-1);

  if (!last) {
    throw frogbotError('request.invalid', 'At least one user message is required');
  }

  if (last.role === 'assistant' && chatId !== undefined) {
    const chat = await findWritableChat({ req, agentSlug, chatId, channelAccess });

    assertSameKind({ chat, kind });

    return resumeChat({
      req,
      agentSlug,
      chat,
      message: last,
      tools,
      mode: selection.mode,
      approvalScopes,
    });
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
    : await createChat({ req, agentSlug, messages: newMessages, autoApprove, parentChat, kind });

  const inherited =
    chat && via === 'code' && selection.mode === undefined
      ? (await findGoverningSelection({ req, chatId: chat.id })).mode
      : undefined;

  const turnSelection = inherited === undefined ? selection : { ...selection, mode: inherited };

  const claim = await claimTurn({ req, chatId: resolvedChatId, from: 'idle' });

  if (!claim) {
    if (!queue) {
      throw frogbotError('turn.in-progress', 'This chat already has a turn in progress.');
    }

    await persistIncoming({
      req,
      chatId: resolvedChatId,
      messages: [last],
      selection: turnSelection,
      delivery,
      via,
    });

    return { status: 'queued', chatId: resolvedChatId, messageId: last.id, delivery };
  }

  try {
    await persistIncoming({
      req,
      chatId: resolvedChatId,
      messages: newMessages,
      selection: turnSelection,
      via,
    });

    const uiMessages = await loadChatHistory({
      req,
      chatId: resolvedChatId,
      tools,
      agent: agentSlug,
    });

    if (chat && !chat.title?.trim()) {
      await savePlaceholderTitle({ req, chatId: resolvedChatId, history: uiMessages });
    }

    return { status: 'ready', chatId: resolvedChatId, uiMessages, claim, selection: turnSelection };
  } catch (error) {
    await releaseTurn({ req, claim, state: 'idle' });

    throw error;
  }
}

function assertSameKind({ chat, kind }: { chat: ChatDocument; kind?: ChatKind }): void {
  if ((chat.kind ?? undefined) === kind) return;

  throw frogbotError(
    'turn.not-found',
    chat.kind === 'consult'
      ? `Chat '${chat.id}' is a consult another chat's run started, so only that run can continue it. Branch it into a new chat to keep going, unless its agent is mode 'subagent'.`
      : `Chat '${chat.id}' is a person's chat, not a consult, so a consult can't continue it.`,
  );
}

async function createChat({
  req,
  agentSlug,
  messages,
  autoApprove,
  parentChat,
  kind,
}: Pick<ResolveChatContextProps, 'req' | 'agentSlug' | 'autoApprove' | 'parentChat' | 'kind'> & {
  messages: UIMessage[];
}): Promise<DocID> {
  const title = placeholderChatTitle(messages);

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
}: {
  req: FrogBotRequest;
  chatId: DocID;
  messages: UIMessage[];
  selection: AgentSelection;
  delivery?: MessageDelivery;
  via?: TurnActor['via'];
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
            [TURN_CONTEXT_FIELD]: null,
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
              { status: { not_equals: 'queued' } },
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

async function resumeChat({
  req,
  agentSlug,
  chat,
  message,
  tools,
  mode,
  approvalScopes = {},
}: {
  req: FrogBotRequest;
  agentSlug: string;
  chat: ChatDocument;
  message: UIMessage;
  tools: unknown;
  mode?: string;
  approvalScopes?: Record<string, ApprovalScope>;
}): Promise<ChatContext> {
  const turnMessage = await findTurnMessage({ req, chatId: chat.id });

  if (!turnMessage || turnMessage.id !== message.id) {
    throw frogbotError('turn.not-awaiting', 'This message is not awaiting input.');
  }

  const outputs = message.parts.filter(
    (part) =>
      isToolPart(part) &&
      (part.state === 'output-available' || part.state === 'approval-responded'),
  );

  if (outputs.length === 0) {
    throw frogbotError('request.invalid', 'Submit a tool output or approval for a pending call.');
  }

  const pending = new Set(
    getPendingCalls({ message: turnMessage, chatId: chat.id, agentSlug }).map(
      ({ toolCallId }) => toolCallId,
    ),
  );

  const answers = outputs.filter((part) => isToolPart(part) && pending.has(part.toolCallId));

  if (answers.length === 0) {
    throw frogbotError('turn.already-settled', 'This call has already been answered.');
  }

  let allSettled = false;

  for (const part of answers) {
    if (!isToolPart(part)) continue;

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

    if (
      part.state === 'approval-responded' &&
      part.approval.approved &&
      approvalScopes[part.toolCallId] === 'chat' &&
      !offersGrant(turnMessage, part.toolCallId)
    ) {
      throw frogbotError(
        'request.invalid',
        `Tool call '${part.toolCallId}' can only be approved once, not for the whole chat.`,
      );
    }
  }

  for (const part of answers) {
    if (!isToolPart(part)) continue;

    const scope = approvalScopes[part.toolCallId];
    const outcome =
      part.state === 'approval-responded'
        ? {
            approved: part.approval.approved,
            reason: part.approval.reason,
            ...(scope ? { scope } : {}),
          }
        : part.state === 'output-available'
          ? { output: part.output }
          : undefined;

    if (!outcome) continue;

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

  if (mode !== undefined) await saveGoverningMode({ req, chatId: chat.id, mode });

  const claim = await claimTurn({ req, chatId: chat.id, from: 'awaiting' });

  if (!claim) throw frogbotError('turn.in-progress', 'This turn is already continuing.');

  try {
    const uiMessages = await loadChatHistory({ req, chatId: chat.id, tools, agent: agentSlug });
    const selection = await findGoverningSelection({ req, chatId: chat.id });

    return { status: 'ready', chatId: chat.id, uiMessages, claim, selection };
  } catch (error) {
    await releaseTurn({ req, claim, state: 'awaiting' });

    throw error;
  }
}

function offersGrant(message: UIMessage, toolCallId: string): boolean {
  const part = message.parts.find(
    (candidate) => isToolPart(candidate) && candidate.toolCallId === toolCallId,
  );

  return (
    part !== undefined &&
    isToolPart(part) &&
    part.state === 'approval-requested' &&
    readGrantOffer(part.approval.descriptor) !== undefined
  );
}
