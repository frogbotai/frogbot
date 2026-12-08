import { isDeepStrictEqual } from 'node:util';

import type { DynamicToolUIPart, ToolSet, ToolUIPart, UIMessage } from 'ai';
import { asSchema, getToolName, isToolUIPart } from 'ai';

import { TURN_CONTEXT_FIELD } from '../../agents/context/store.js';
import { chatToolRefiners, type toolRefiners } from '../../agents/toolHooks.js';
import type { DocID } from '../../collections/config/types.js';
import { updateIfVersion } from '../../database/compareAndSet.js';
import { frogbotError } from '../../errors/catalog.js';
import { readApprovalMode, readGrantOffer, readSwitchMode } from '../../tools/approval.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { StoredMessageUsage } from '../collections/messages.js';
import { mergeUsage, MESSAGE_USAGE_CONTEXT_KEY } from '../collections/messages.js';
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
  mode?: string | null;
  author?: TurnActor | null;
  settlements?: Record<string, ClientToolSettlement> | null;
  version?: number | null;
  usage?: StoredMessageUsage | null;
  createdAt: string;
};

const MAX_WRITE_ATTEMPTS = 5;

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
    ...(part.state === 'approval-requested' ? { approval: pendingApproval(part.approval) } : {}),
    messageId: message.id,
    chatId,
    agentSlug,
    createdAt: message.createdAt,
  }));
}

function pendingApproval({
  requestReason,
  descriptor,
}: {
  requestReason?: string;
  descriptor?: unknown;
}): NonNullable<PendingCall['approval']> {
  const grant = readGrantOffer(descriptor);
  const switchMode = readSwitchMode(descriptor);

  return {
    ...(requestReason ? { reason: requestReason } : {}),
    ...(grant ? { grant } : {}),
    ...(switchMode ? { switchMode } : {}),
  };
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
    where: { and: [{ chat: { equals: chatId } }, { status: { not_equals: 'queued' } }] },
    sort: ['-createdAt', '-id'],
    limit: 1,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const message = result.docs[0] as TurnMessageDocument | undefined;

  return message?.role === 'assistant' ? message : undefined;
}

export async function loadChatHistory({
  req,
  chatId,
  tools,
  agent,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  tools: unknown;
  /** The chat's agent: its `transformToolInput` hooks rebuild each approved call's input. */
  agent?: string;
}): Promise<UIMessage[]> {
  const chat = messagesConfig(req);
  const set = toolSet(tools);
  const refinersByMode = new Map<string | undefined, Refiners>();
  const refinersFor = (mode: string | undefined): Refiners => {
    if (!agent) return undefined;

    if (!refinersByMode.has(mode)) {
      refinersByMode.set(mode, chatToolRefiners({ req, agent, chatId, tools: set, mode }));
    }

    return refinersByMode.get(mode);
  };

  const history = await req.frogbot.find({
    collection: chat.messagesSlug,
    where: { and: [{ chat: { equals: chatId } }, { status: { not_equals: 'queued' } }] },
    sort: ['createdAt', 'id'],
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const messages = messagesToUIMessages((history.docs as TurnMessageDocument[]).map(withUsage));
  const rebuilt: Rebuilt[] = [];
  const checked = await Promise.all(
    messages.map((message) => withRebuildableInputs({ message, tools: set, refinersFor, rebuilt })),
  );

  return validateChatMessages(
    checked,
    set,
    rebuiltRefiners({ refiners: refinersFor(undefined), rebuilt }),
  );
}

type Refiners = ReturnType<typeof toolRefiners>;

type Rebuilt = { tool: string; parsed: unknown; input: unknown };

function rebuiltRefiners({
  refiners,
  rebuilt,
}: {
  refiners: Refiners;
  rebuilt: readonly Rebuilt[];
}): Refiners {
  if (!refiners) return undefined;

  return Object.fromEntries(
    Object.entries(refiners).map(([tool, refine]) => [
      tool,
      async (input: unknown) => {
        const match = rebuilt.find(
          (entry) => entry.tool === tool && isDeepStrictEqual(entry.parsed, input),
        );

        return match ? structuredClone(match.input) : await refine(input);
      },
    ]),
  );
}

async function withRebuildableInputs({
  message,
  tools,
  refinersFor,
  rebuilt,
}: {
  message: UIMessage;
  tools: ToolSet | undefined;
  refinersFor: (mode: string | undefined) => Refiners;
  rebuilt: Rebuilt[];
}): Promise<UIMessage> {
  const parts = await Promise.all(
    message.parts.map(async (part): Promise<UIMessage['parts'][number]> => {
      if (!isToolUIPart(part) || part.type === 'dynamic-tool') return part;

      const name = getToolName(part);
      const tool = tools && Object.hasOwn(tools, name) ? tools[name] : undefined;

      if (!tool) return part;

      const raw = part.approval && 'inputSchemaInput' in part.approval;

      if (raw) {
        const refine = refinersFor(readApprovalMode(part.approval?.descriptor))?.[name];
        const parsed = await rebuilds({ part, tool, refine });

        if (parsed.ok) {
          rebuilt.push({ tool: name, parsed: parsed.value, input: part.input });

          return part;
        }
      }

      const plain = raw ? withoutSchemaInput(part) : part;

      if (!isFinished(plain) || (await accepts(tool, plain.input))) return plain;

      const { type: _type, ...rest } = plain;

      return { ...rest, type: 'dynamic-tool', toolName: name };
    }),
  );

  return { ...message, parts };
}

function withoutSchemaInput(part: ToolUIPart): ToolUIPart {
  const { inputSchemaInput: _raw, ...approval } = part.approval!;

  return { ...part, approval } as ToolUIPart;
}

async function accepts(tool: ToolSet[string], input: unknown): Promise<boolean> {
  const schema = asSchema(tool.inputSchema);

  if (!schema.validate) return true;

  try {
    return (await schema.validate(structuredClone(input))).success;
  } catch {
    return false;
  }
}

async function rebuilds({
  part,
  tool,
  refine,
}: {
  part: ToolUIPart | DynamicToolUIPart;
  tool: ToolSet[string];
  refine: ((input: unknown) => Promise<unknown>) | undefined;
}): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const schema = asSchema(tool.inputSchema);

  if (!schema.validate) return { ok: true, value: part.approval?.inputSchemaInput };

  try {
    const parsed = await schema.validate(structuredClone(part.approval?.inputSchemaInput));

    if (!parsed.success) return { ok: false };

    const input = refine ? await refine(structuredClone(parsed.value)) : parsed.value;

    return isDeepStrictEqual(input, part.input) ? { ok: true, value: parsed.value } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function withUsage({ usage, ...message }: TurnMessageDocument): PersistedMessage {
  if (!usage?.model) return message;

  const metadata =
    message.metadata && typeof message.metadata === 'object' && !Array.isArray(message.metadata)
      ? message.metadata
      : {};

  return { ...message, metadata: { ...metadata, usage: { model: usage.model } } };
}

function isToolSet(tools: object): tools is ToolSet {
  return Object.values(tools).every((tool) => typeof tool === 'object' && tool !== null);
}

function toolSet(tools: unknown): ToolSet | undefined {
  if (tools === undefined || tools === null) return undefined;
  if (typeof tools === 'object' && isToolSet(tools)) return tools;

  throw new TypeError('[frogbot] Chat tools must be an object of AI SDK tools.');
}

export async function persistTurnMessage({
  req,
  chatId,
  message,
  createdAt,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  message: UIMessage;
  createdAt?: string;
}): Promise<void> {
  const chat = messagesConfig(req);
  const { metadata, usage } = splitMetadata(message.metadata);

  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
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

      if (created) return;

      continue;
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

    if (written) return;
  }

  throw frogbotError(
    'turn.write-conflict',
    `Message '${message.id}' changed during every write attempt.`,
  );
}

/**
 * Writes a stored message only while its version is unchanged. The write runs no collection hooks,
 * so the message's search `text` is set here whenever `parts` changes.
 */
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
      .filter((part): part is ToolPart => isToolPart(part) && !!settlements[part.toolCallId])
      .map((part) => [part.toolCallId, part]),
  );

  if (settled.size === 0) return parts;

  return parts.map((part) => {
    if (!isToolPart(part)) return part;

    const stored = settled.get(part.toolCallId);

    return stored && !(stored.state === 'approval-responded' && isFinished(part)) ? stored : part;
  });
}

function isFinished(part: ToolPart): boolean {
  return (
    part.state === 'output-available' ||
    part.state === 'output-error' ||
    part.state === 'output-denied'
  );
}

function splitMetadata(metadata: unknown): { metadata?: unknown; usage?: StoredMessageUsage } {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return { metadata };

  const { usage, ...rest } = metadata as Record<string, unknown> & { usage?: StoredMessageUsage };

  return {
    ...(Object.keys(rest).length === 0 ? {} : { metadata: rest }),
    ...(usage === undefined ? {} : { usage }),
  };
}
