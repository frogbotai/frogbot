import type { DynamicToolUIPart, ToolSet, ToolUIPart, UIMessage } from 'ai';
import { getToolName, isToolUIPart } from 'ai';
import type { Where } from 'payload';

import { TURN_CONTEXT_FIELD } from '../../agents/context/store.js';
import type { DocID } from '../../collections/config/types.js';
import { updateIfVersion } from '../../database/compareAndSet.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { MessageUsage } from '../collections/messages.js';
import { mergeUsage, MESSAGE_USAGE_CONTEXT_KEY, SENT_MESSAGES } from '../collections/messages.js';
import { latestCompaction } from '../compaction/history.js';
import { messagesToUIMessages, type PersistedMessage } from '../messagesToUIMessages.js';
import { messageText } from '../messageText.js';
import { validateChatMessages } from '../validateMessages.js';
import type { ClientToolSettlement, MessageDelivery, PendingCall, TurnActor } from './types.js';

export type ToolPart = ToolUIPart | DynamicToolUIPart;

export type TurnMessageDocument = {
  id: string;
  chat: DocID | { id: DocID };
  role: UIMessage['role'];
  parts: UIMessage['parts'];
  metadata?: unknown;
  status?: 'active' | 'queued' | null;
  delivery?: MessageDelivery | null;
  model?: string | null;
  reasoning?: string | null;
  author?: TurnActor | null;
  clientNonce?: string | null;
  settlements?: Record<string, ClientToolSettlement> | null;
  version?: number | null;
  usage?: MessageUsage | null;
  createdAt: string;
};

const MAX_WRITE_ATTEMPTS = 5;

const HISTORY_PAGE = 50;

/** The error the model reads for a call cut off by a stop or a crash. */
export const INTERRUPTED_TOOL_ERROR = 'Interrupted before the tool call completed.';

export function isToolPart(part: UIMessage['parts'][number]): part is ToolPart {
  return isToolUIPart(part);
}

export function getPendingCalls({
  message,
  chatId,
  agentSlug,
}: {
  message: TurnMessageDocument;
  chatId: DocID;
  agentSlug: string;
}): PendingCall[] {
  return message.parts.filter(isPendingPart(message)).map((part) => ({
    toolCallId: part.toolCallId,
    toolName: getToolName(part),
    input: part.input,
    ...(part.state === 'approval-requested'
      ? {
          approval: part.approval.requestReason ? { reason: part.approval.requestReason } : {},
        }
      : {}),
    messageId: message.id,
    chatId,
    agentSlug,
    createdAt: message.createdAt,
  }));
}

export function hasPendingCalls(message: TurnMessageDocument): boolean {
  return message.parts.some(isPendingPart(message));
}

export function hasPendingParts(message: Pick<UIMessage, 'parts'>): boolean {
  return message.parts.some(isPendingPart({ settlements: null }));
}

/**
 * Settles calls a stop or a crash cut off as `output-error`, so the model reads that they did not
 * finish, and marks them `toolMetadata.interrupted`, so the chat shows them as stopped, not
 * failed. `toolMetadata` stays in the UI message and never reaches the model.
 */
export function repairInterruptedParts(parts: UIMessage['parts']): UIMessage['parts'] {
  return parts.map((part) =>
    isToolPart(part) &&
    part.providerExecuted !== true &&
    (part.state === 'input-streaming' || part.state === 'input-available')
      ? {
          ...part,
          state: 'output-error',
          input: part.input,
          errorText: INTERRUPTED_TOOL_ERROR,
          toolMetadata: { ...part.toolMetadata, interrupted: true },
        }
      : part,
  );
}

export async function findMessage({
  req,
  id,
}: {
  req: FrogBotRequest;
  id: string;
}): Promise<TurnMessageDocument | undefined> {
  const chat = messagesConfig(req);

  const message = await req.frogbot.findByID({
    collection: chat.messagesSlug,
    id,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  });

  if (!message) return undefined;

  const { [TURN_CONTEXT_FIELD]: _context, ...visible } = message as Record<string, unknown>;

  return visible as TurnMessageDocument;
}

export async function findTurnMessage({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<TurnMessageDocument | undefined> {
  const chat = messagesConfig(req);

  const result = await req.frogbot.find({
    collection: chat.messagesSlug,
    where: { and: [{ chat: { equals: chatId } }, SENT_MESSAGES] },
    sort: ['-createdAt', '-id'],
    limit: 1,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const message = result.docs[0] as TurnMessageDocument | undefined;

  return message?.role === 'assistant' ? message : undefined;
}

/** A chat's messages, oldest first, without the ones still queued to send. */
export async function findSentMessages({
  req,
  chatId,
  overrideAccess,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  overrideAccess: boolean;
}): Promise<TurnMessageDocument[]> {
  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: { and: [{ chat: { equals: chatId } }, SENT_MESSAGES] },
    sort: ['createdAt', 'id'],
    pagination: false,
    depth: 0,
    req,
    overrideAccess,
  });

  return docs as TurnMessageDocument[];
}

/**
 * A chat's messages, oldest first, back to at least the first one its latest compaction keeps, or
 * all of them when it has none. Reads the newest first, in growing pages.
 */
export async function loadChatHistory({
  req,
  chatId,
  tools,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  tools: ToolSet;
}): Promise<UIMessage[]> {
  const newest: TurnMessageDocument[] = [];

  for (;;) {
    const limit = newest.length * 3 || HISTORY_PAGE;

    const { docs } = await req.frogbot.find({
      collection: messagesConfig(req).messagesSlug,
      where: {
        and: [{ chat: { equals: chatId } }, SENT_MESSAGES, ...olderThan(newest)],
      },
      sort: ['-createdAt', '-id'],
      limit,
      pagination: false,
      depth: 0,
      req,
      overrideAccess: true,
    });

    newest.push(...(docs as TurnMessageDocument[]));

    const history = messagesToUIMessages(newest.map(withUsage).reverse());

    if (docs.length < limit || (await holdsCompacted({ req, chatId, history }))) {
      return validateChatMessages(history, tools);
    }
  }
}

function olderThan(newest: readonly TurnMessageDocument[]): Where[] {
  const last = newest.at(-1);

  if (!last) return [];

  const sameTime = newest.filter(({ createdAt }) => createdAt === last.createdAt);

  return [
    { createdAt: { less_than_equal: last.createdAt } },
    { id: { not_in: sameTime.map(({ id }) => id) } },
  ];
}

async function holdsCompacted({
  req,
  chatId,
  history,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  history: UIMessage[];
}): Promise<boolean> {
  const keepFrom = latestCompaction(history)?.part.data.keepFrom;

  if (keepFrom === undefined) return false;
  if (history.some(({ id }) => id === keepFrom)) return true;

  const { totalDocs } = await req.frogbot.count({
    collection: messagesConfig(req).messagesSlug,
    where: { and: [{ id: { equals: keepFrom } }, { chat: { equals: chatId } }] },
    req,
    overrideAccess: true,
  });

  return totalDocs === 0;
}

function withUsage({ usage, ...message }: TurnMessageDocument): PersistedMessage {
  if (!usage?.model) return message;

  const metadata =
    message.metadata && typeof message.metadata === 'object' && !Array.isArray(message.metadata)
      ? message.metadata
      : {};

  return { ...message, metadata: { ...metadata, usage: { model: usage.model } } };
}

/**
 * Saves a turn's reply. With `fence`, the reply is saved only while it answers true: it is checked
 * before each write and after it, and a write that landed once it answers false is undone. Returns
 * whether the reply was saved and kept.
 */
export async function persistTurnMessage({
  req,
  chatId,
  message,
  createdAt,
  fence,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  message: UIMessage;
  createdAt?: string;
  fence?: () => Promise<boolean>;
}): Promise<boolean> {
  const chat = messagesConfig(req);
  const { metadata, usage } = splitMetadata(message.metadata);
  const holds = async () => !fence || (await fence());

  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    if (!(await holds())) return false;

    const stored = await findMessage({ req, id: message.id });

    if (!stored) {
      const created = await req.frogbot
        .create({
          collection: chat.messagesSlug,
          data: {
            id: message.id,
            chat: chatId,
            role: message.role,
            parts: message.parts,
            version: 0,
            ...(createdAt ? { createdAt } : {}),
            ...(metadata === undefined ? {} : { metadata }),
          },
          context: { [MESSAGE_USAGE_CONTEXT_KEY]: usage ?? null },
          req,
          overrideAccess: true,
        })
        .then(
          () => true,
          async (error: unknown) => {
            if (await findMessage({ req, id: message.id })) return false;

            throw error;
          },
        );

      if (!created) continue;
      if (await holds()) return true;

      await undoCreate({ req, id: message.id });

      return false;
    }

    const written = await updateMessageIfVersion({
      req,
      message: stored,
      data: {
        parts: preserveSettledParts({ parts: message.parts, stored }),
        ...(metadata === undefined ? {} : { metadata }),
        ...(usage === undefined ? {} : { usage: mergeUsage(stored.usage, usage) }),
      },
    });

    if (!written) continue;
    if (await holds()) return true;

    await updateMessageIfVersion({
      req,
      message: { ...stored, version: (stored.version ?? 0) + 1 },
      data: {
        parts: stored.parts,
        ...(stored.metadata === undefined ? {} : { metadata: stored.metadata }),
        ...(stored.usage ? { usage: stored.usage } : {}),
      },
    });

    return false;
  }

  throw frogbotError(
    'turn.write-conflict',
    `Message '${message.id}' changed during every write attempt.`,
  );
}

async function undoCreate({ req, id }: { req: FrogBotRequest; id: string }): Promise<void> {
  if ((await findMessage({ req, id }))?.version !== 0) return;

  await req.frogbot.delete({
    collection: messagesConfig(req).messagesSlug,
    id,
    req,
    overrideAccess: true,
  });
}

export function updateMessageIfVersion({
  req,
  message,
  data,
}: {
  req: FrogBotRequest;
  message: Pick<TurnMessageDocument, 'id' | 'role' | 'version'>;
  data: Record<string, unknown>;
}): Promise<boolean> {
  return updateIfVersion({
    req,
    collection: messagesConfig(req).messagesSlug,
    id: message.id,
    version: message.version ?? 0,
    data: data.parts
      ? { ...data, text: messageText({ role: message.role, parts: data.parts }) }
      : data,
  });
}

export function messagesConfig(req: FrogBotRequest) {
  const chat = req.frogbot.config.chat;

  if (!chat.enabled) throw new Error('[frogbot] Chat turns require chat persistence.');

  return chat;
}

function isPendingPart({
  settlements,
}: Pick<TurnMessageDocument, 'settlements'>): (
  part: UIMessage['parts'][number],
) => part is ToolPart {
  return (part): part is ToolPart =>
    isToolPart(part) &&
    (part.state === 'input-available' ||
      (part.state === 'approval-requested' && part.approval.isAutomatic !== true)) &&
    part.providerExecuted !== true &&
    !settlements?.[part.toolCallId];
}

function preserveSettledParts({
  parts,
  stored,
}: {
  parts: UIMessage['parts'];
  stored: TurnMessageDocument;
}): UIMessage['parts'] {
  const settlements = stored.settlements ?? {};

  const settled = new Map(
    stored.parts
      .filter(
        (part): part is ToolPart =>
          isToolPart(part) && (!!settlements[part.toolCallId] || isOutputUpdated(part)),
      )
      .map((part) => [part.toolCallId, part]),
  );

  if (settled.size === 0) return parts;

  return parts.map((part) => {
    if (!isToolPart(part)) return part;

    const stored = settled.get(part.toolCallId);

    return stored && !(stored.state === 'approval-responded' && isFinished(part)) ? stored : part;
  });
}

/** Marks a part whose output `updateToolOutput` replaced, so a later save of the turn keeps it. */
export const OUTPUT_UPDATED = 'outputUpdated';

function isOutputUpdated(part: ToolPart): boolean {
  return part.toolMetadata?.[OUTPUT_UPDATED] === true;
}

function isFinished(part: ToolPart): boolean {
  return (
    part.state === 'output-available' ||
    part.state === 'output-error' ||
    part.state === 'output-denied'
  );
}

function splitMetadata(metadata: unknown): { metadata?: unknown; usage?: MessageUsage } {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return { metadata };

  const { usage, ...rest } = metadata as Record<string, unknown> & { usage?: MessageUsage };

  return {
    ...(Object.keys(rest).length === 0 ? {} : { metadata: rest }),
    ...(usage === undefined ? {} : { usage }),
  };
}
