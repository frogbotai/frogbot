import type { UIMessage, UIMessageChunk } from 'ai';
import { generateId, getToolName } from 'ai';

import { assertAgentAccess, getAgent } from '../../agents/service.js';
import type { DocID } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import { canUseTool } from '../../tools/access.js';
import type { ClientTool } from '../../tools/types.js';
import { isClientTool } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { assertCanWriteChat } from '../access/canWriteChat.js';
import type { ChannelChatAccess } from '../channelAccess.js';
import type { ChatDocument } from '../findChat.js';
import { findChat } from '../findChat.js';
import { actorFromRequest } from './actor.js';
import { appendTurnEvents } from './events.js';
import type { ToolPart, TurnMessageDocument } from './messages.js';
import {
  findTurnMessage,
  getPendingCalls,
  isToolPart,
  updateMessageIfVersion,
} from './messages.js';
import { promoteQueuedMessage } from './queue.js';
import { closeAwaitingTurn, findTurnState } from './state.js';
import type { ClientToolSettlement, PendingCall, TurnActor } from './types.js';

export const DISMISSED_TOOL_ERROR = 'Dismissed by the user.';
export const CANCELLED_TOOL_ERROR = 'Cancelled because the user dismissed a related request.';

const MAX_SETTLE_ATTEMPTS = 5;

export type SettleOutcome =
  | { output: unknown; dismissed?: never; approved?: never }
  | { dismissed: true; output?: never; approved?: never }
  | { approved: boolean; reason?: string; output?: never; dismissed?: never };

export type SettleClientToolCallProps = {
  req: FrogBotRequest;
  chatId: DocID;
  toolCallId: string;
  outcome: SettleOutcome;
  actor?: TurnActor;
  channelAccess?: ChannelChatAccess;
};

export type SettleClientToolCallResult = {
  status: 'settled' | 'already-settled';
  part: ToolPart;
  allSettled: boolean;
};

export async function settleClientToolCall({
  req,
  chatId,
  toolCallId,
  outcome,
  actor,
  channelAccess,
}: SettleClientToolCallProps): Promise<SettleClientToolCallResult> {
  const chat = await findChat({ req, chatId, channelAccess });
  const agentSlug = chat.agent ?? '';

  await assertAgentAccess({ req, agent: getAgent({ req, slug: agentSlug }) });

  return settleCall({
    req,
    agentSlug,
    chat,
    toolCallId,
    outcome,
    actor: actor ?? actorFromRequest(req),
  });
}

export async function listPendingCalls({
  req,
  chatId,
  channelAccess,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  channelAccess?: ChannelChatAccess;
}): Promise<PendingCall[]> {
  const chat = await findChat({ req, chatId, channelAccess });

  if ((await findTurnState({ req, chatId: chat.id })) !== 'awaiting') return [];

  const message = await findTurnMessage({ req, chatId: chat.id });

  return message ? getPendingCalls({ message, chatId: chat.id, agentSlug: chat.agent ?? '' }) : [];
}

export async function settleCall({
  req,
  agentSlug,
  chat,
  toolCallId,
  outcome,
  actor,
}: {
  req: FrogBotRequest;
  agentSlug: string;
  chat: ChatDocument;
  toolCallId: string;
  outcome: SettleOutcome;
  actor: TurnActor;
}): Promise<SettleClientToolCallResult> {
  assertCanWriteChat({ req, chat });

  const chatId = chat.id;
  const agent = getAgent({ req, slug: agentSlug });
  const awaiting = (await findTurnState({ req, chatId })) === 'awaiting';

  for (let attempt = 0; attempt < MAX_SETTLE_ATTEMPTS; attempt++) {
    const message = await findSettlementMessage({ req, chatId, toolCallId });
    const part = message?.parts.find(
      (candidate): candidate is ToolPart =>
        isToolPart(candidate) && candidate.toolCallId === toolCallId,
    );

    if (!message || !part) {
      throw frogbotError('turn.call-not-found', `Tool call '${toolCallId}' was not found.`);
    }

    const pending = getPendingCalls({ message, chatId, agentSlug });
    const call = pending.find((candidate) => candidate.toolCallId === toolCallId);

    if (!call) return { status: 'already-settled', part, allSettled: pending.length === 0 };

    if (!awaiting) throw frogbotError('turn.not-awaiting', 'This chat is not awaiting input.');

    const tool = (agent.config.tools ?? []).find(
      (candidate): candidate is ClientTool =>
        isClientTool(candidate) && candidate.slug === getToolName(part),
    );

    if (tool?.client.access && !(await tool.client.access({ req, call }))) {
      throw frogbotError('turn.forbidden', 'You cannot settle this call.');
    }

    if (part.state === 'approval-requested') {
      const serverTool = (agent.config.tools ?? []).find(
        (candidate) => !isClientTool(candidate) && candidate.slug === getToolName(part),
      );

      if (
        serverTool &&
        !(await canUseTool({
          tool: serverTool,
          req,
          agent: { slug: agentSlug, runId: generateId(), chatId },
          logger: req.frogbot.logger,
        }))
      ) {
        throw frogbotError('turn.forbidden', 'You cannot answer this approval.');
      }
    }

    const settledPart = await settledPartFor({ req, tool, part, outcome });
    const closes = settledPart.state === 'output-error' || settledPart.state === 'output-denied';

    const at = new Date().toISOString();
    const settlements: Record<string, ClientToolSettlement> = {
      ...message.settlements,
      [toolCallId]: { outcome: settlementOutcome(settledPart), actor, at },
    };

    const parts = message.parts.map((candidate) => {
      if (!isToolPart(candidate)) return candidate;

      if (candidate.toolCallId === toolCallId) return settledPart;

      if (!closes) return candidate;

      if (!pending.some(({ toolCallId: id }) => id === candidate.toolCallId)) return candidate;

      settlements[candidate.toolCallId] = { outcome: 'cancelled', actor, at };

      return terminal(candidate, CANCELLED_TOOL_ERROR);
    }) as UIMessage['parts'];

    const written = await updateMessageIfVersion({
      req,
      message,
      data: { parts, settlements },
    });

    if (!written) continue;

    const allSettled = pending.length === 1 || closes;
    const answer = answerChunk(settledPart);

    if (answer) await appendTurnEvents({ req, chatId, messageId: message.id, chunks: [answer] });

    if (closes && (await closeAwaitingTurn({ req, chatId }))) {
      await promoteQueuedMessage({ req, chatId });
    }

    return { status: 'settled', part: settledPart, allSettled };
  }

  throw frogbotError(
    'turn.write-conflict',
    `Tool call '${toolCallId}' changed during every attempt.`,
  );
}

async function findSettlementMessage({
  req,
  chatId,
  toolCallId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  toolCallId: string;
}): Promise<TurnMessageDocument | undefined> {
  const message = await findTurnMessage({ req, chatId });

  if (message?.parts.some((part) => isToolPart(part) && part.toolCallId === toolCallId)) {
    return message;
  }

  return undefined;
}

async function settledPartFor({
  req,
  tool,
  part,
  outcome,
}: {
  req: FrogBotRequest;
  tool?: ClientTool;
  part: ToolPart;
  outcome: SettleOutcome;
}): Promise<ToolPart> {
  if (outcome.dismissed) return terminal(part, DISMISSED_TOOL_ERROR);

  if (part.state === 'approval-requested') {
    if (outcome.approved === undefined) {
      throw frogbotError('turn.invalid-output', `Tool '${getToolName(part)}' needs an approval.`);
    }

    const reason = outcome.reason?.trim();
    const approval = {
      ...part.approval,
      approved: outcome.approved,
      ...(reason ? { reason } : {}),
    };

    return (
      outcome.approved || reason
        ? { ...part, state: 'approval-responded', approval }
        : { ...part, state: 'output-denied', approval }
    ) as ToolPart;
  }

  if (outcome.approved !== undefined) {
    throw frogbotError(
      'turn.invalid-output',
      `Tool '${getToolName(part)}' is not awaiting approval.`,
    );
  }

  return {
    ...part,
    state: 'output-available',
    output: await validateOutput({ req, tool, part, output: outcome.output }),
  } as ToolPart;
}

function answerChunk(part: ToolPart): UIMessageChunk | undefined {
  if (part.state === 'approval-responded') {
    return {
      type: 'tool-approval-response',
      approvalId: part.approval.id,
      approved: part.approval.approved,
      ...(part.approval.reason ? { reason: part.approval.reason } : {}),
    };
  }

  if (part.state === 'output-available') {
    return { type: 'tool-output-available', toolCallId: part.toolCallId, output: part.output };
  }

  return undefined;
}

function settlementOutcome(part: ToolPart): ClientToolSettlement['outcome'] {
  if (part.state === 'output-error') return 'dismissed';

  if (part.state === 'approval-responded') return part.approval.approved ? 'approved' : 'denied';

  if (part.state === 'output-denied') return 'denied';

  return 'answered';
}

async function validateOutput({
  req,
  tool,
  part,
  output,
}: {
  req: FrogBotRequest;
  tool?: ClientTool;
  part: ToolPart;
  output: unknown;
}): Promise<unknown> {
  if (!tool) {
    throw frogbotError('turn.invalid-output', `Tool '${getToolName(part)}' cannot be answered.`);
  }

  const parsed = await tool.outputSchema.safeParseAsync(output);

  if (!parsed.success) {
    throw frogbotError('turn.invalid-output', `Invalid output for '${tool.slug}'.`);
  }

  const valid =
    (await tool.client.validate?.({ req, input: part.input, output: parsed.data })) ?? true;

  if (valid !== true) throw frogbotError('turn.invalid-output', valid);

  return parsed.data;
}

function terminal(part: ToolPart, errorText: string): ToolPart {
  return { ...part, state: 'output-error', errorText } as ToolPart;
}
