import type { UIMessage, UIMessageChunk } from 'ai';
import {
  consumeStream,
  createUIMessageStream,
  generateId,
  isToolUIPart,
  toUIMessageStream,
} from 'ai';

import { withAgentAccessChecked } from '../../agents/service.js';
import type { AgentInstance, AgentSelection, AgentStreamResult } from '../../agents/types.js';
import { aiErrorText } from '../../ai/aiError.js';
import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { ToolApprovalDescriptor, ToolGrant } from '../../tools/approval.js';
import { readApprovalMode } from '../../tools/approval.js';
import { isClientTool } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { toCompactedModelMessages } from '../compaction/history.js';
import { createCompactionParts } from '../compaction/stream.js';
import { createMessageUsage, persistAssistantMessage } from '../messagePersistence.js';
import { toolErrorText } from '../toolErrorText.js';
import {
  findMessage,
  hasPendingParts,
  persistTurnMessage,
  repairInterruptedParts,
} from './messages.js';
import { promoteQueuedMessage } from './queue.js';
import { assertStoredSelection } from './selection.js';
import { messageSourceIds, toolSources } from './sources.js';
import { holdTurn, releaseTurn } from './state.js';
import { runSummaries } from './summaries.js';
import type { TurnHookArgs, TurnOutcome } from './turnHooks.js';
import { runAfterTurn, runBeforeTurn } from './turnHooks.js';
import type { ClientToolsOption, TurnClaim } from './types.js';

export type StreamTurnProps = {
  req: FrogBotRequest;
  agent: AgentInstance;
  claim: TurnClaim;
  uiMessages: UIMessage[];
  strictAttachments?: boolean;
  selection: AgentSelection;
  clientTools?: ClientToolsOption;
  /** Whether the turn is trusted. Every caller has already checked agent access. */
  overrideAccess?: boolean;
  autoApprove?: boolean;
  /** `false` skips memory extraction after the turn. */
  remember?: false;
  abortSignal?: AbortSignal;
  onError?: (error: unknown) => string;
};

export type TurnStream = {
  result: AgentStreamResult;
  uiMessageStream: ReadableStream<UIMessageChunk>;
  persistence: Promise<void>;
};

const TURN_ERROR_MESSAGE =
  'Something went wrong generating a reply. Check the terminal for details.';

export function allClientTools(agent: AgentInstance): ClientToolsOption {
  return {
    kinds: [
      ...new Set((agent.config.tools ?? []).filter(isClientTool).map((tool) => tool.client.kind)),
    ],
    approval: true,
  };
}

function describeApprovals({
  offers,
  mode,
}: {
  offers: ReadonlyMap<string, ToolGrant>;
  mode: string | undefined;
}) {
  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) => {
      if (chunk.type !== 'tool-approval-request') {
        controller.enqueue(chunk);

        return;
      }

      const grant = offers.get(chunk.toolCallId);
      const descriptor: ToolApprovalDescriptor = {
        ...(grant ? { grant } : {}),
        ...(mode === undefined ? {} : { mode }),
      };

      controller.enqueue(
        Object.keys(descriptor).length > 0 ? { ...chunk, approvalDescriptor: descriptor } : chunk,
      );
    },
  });
}

function resumedMode(message: UIMessage | undefined): { mode?: string } | undefined {
  if (message?.role !== 'assistant') return undefined;

  const part = message.parts.find(
    (candidate) => isToolUIPart(candidate) && candidate.state === 'approval-responded',
  );

  const mode = part && isToolUIPart(part) ? readApprovalMode(part.approval?.descriptor) : undefined;

  return mode === undefined ? {} : { mode };
}

export async function streamTurn({
  req,
  agent,
  claim,
  uiMessages,
  strictAttachments,
  selection,
  clientTools,
  overrideAccess = false,
  autoApprove,
  remember,
  abortSignal,
  onError,
}: StreamTurnProps): Promise<TurnStream> {
  const chatId = claim.chatId;
  const turnReq = await req.frogbot.createRequest({ user: req.user, context: req.context });
  const lease = holdTurn({ req: turnReq, claim });
  const checkpointFailure = new AbortController();
  const signals = [lease.signal, checkpointFailure.signal, ...(abortSignal ? [abortSignal] : [])];

  const last = uiMessages.at(-1);
  const messageId = last?.role === 'assistant' ? last.id : generateId();
  const replyCreatedAt =
    (last?.role === 'assistant'
      ? (await findMessage({ req: turnReq, id: last.id }))?.createdAt
      : undefined) ?? new Date(Date.now() + 2).toISOString();

  const runId = generateId();
  const hooks = agent.config.hooks;
  const mode = selection.mode === undefined ? {} : { mode: selection.mode };
  const turnArgs: TurnHookArgs = {
    req,
    agent: { slug: agent.slug },
    chat: { id: chatId },
    turnId: messageId,
    ...mode,
  };

  const grantOffers = new Map<string, ToolGrant>();

  const afterTurn = (outcome: TurnOutcome, message?: UIMessage) =>
    runAfterTurn({
      hooks,
      args: { ...turnArgs, outcome, ...(message ? { message } : {}) },
      logger: req.frogbot.logger,
    });

  let failed = false;
  let result: AgentStreamResult;
  let mainModel: string;
  const compaction = createCompactionParts();

  try {
    mainModel = (
      await assertStoredSelection({
        agent,
        config: req.frogbot.config.ai!,
        selection,
        req,
      })
    ).model;

    const messages = await toCompactedModelMessages({
      req,
      messages: uiMessages,
      chatId,
      model: mainModel,
      tools: agent.aiAgent.tools,
      onUnavailable: strictAttachments ? 'throw' : 'marker',
    });

    const hookContext =
      last?.role === 'assistant' ? [] : await runBeforeTurn({ hooks, args: turnArgs });

    const resumed = resumedMode(last);

    result = await agent.aiAgent.stream({
      messages,
      options: withAgentAccessChecked({
        req,
        overrideAccess,
        runId,
        chatId,
        replyCreatedAt,
        selection,
        clientTools,
        grantOffers,
        ...(resumed ? { resumed } : {}),
        compaction: { history: uiMessages, emit: compaction.emit },
        humanPaced: true,
        ...(hookContext.length > 0 ? { hookContext } : {}),
        ...(autoApprove === undefined ? {} : { autoApprove }),
        ...(remember === false ? { remember } : {}),
      }),
      abortSignal: AbortSignal.any(signals),
    });
  } catch (error) {
    lease.stop();

    if (await releaseTurn({ req: turnReq, claim, state: 'idle' })) {
      await promoteQueuedMessage({ req: turnReq, chatId });
    }

    await afterTurn('failed');

    throw error;
  }

  let lastStepInputTokens: number | undefined;

  const source = result.stream
    .pipeThrough(
      new TransformStream({
        transform: (part, controller) => {
          if (part.type === 'error') {
            controller.error(part.error);

            return;
          }

          if (part.type === 'finish-step') lastStepInputTokens = part.usage.inputTokens;

          controller.enqueue(part);
        },
      }),
    )
    .pipeThrough(
      toolSources({
        tools: agent.config.tools ?? [],
        ctx: {
          req,
          agent: { slug: agent.slug, runId, chatId },
          overrideAccess,
          chat: { id: chatId },
          ...mode,
        },
        seen: messageSourceIds(last?.role === 'assistant' ? last : undefined),
      }),
    );

  let awaiting = false;

  const describeError =
    onError ??
    ((error: unknown) =>
      aiErrorText({ error, model: mainModel, config: req.frogbot.config.ai }) ??
      (isFrogBotError(error) && error.code !== 'internal' ? error.message : TURN_ERROR_MESSAGE));

  const errorText = (error: unknown) => {
    failed = true;

    return describeError(error);
  };

  const stream = createUIMessageStream({
    originalMessages: uiMessages,
    generateId: () => messageId,
    onError: errorText,
    execute: ({ writer }) => {
      writer.merge(
        compaction
          .wrap(
            toUIMessageStream({
              stream: source,
              tools: agent.aiAgent.tools,
              originalMessages: uiMessages,
              generateMessageId: () => messageId,
              onError: toolErrorText,
              sendSources: true,
              messageMetadata: ({ part }) =>
                part.type === 'finish'
                  ? { usage: createMessageUsage(part.totalUsage, mainModel, lastStepInputTokens) }
                  : undefined,
            }).pipeThrough(describeApprovals({ offers: grantOffers, mode: selection.mode })),
          )
          .pipeThrough(
            runSummaries({
              req,
              tools: agent.config.tools ?? [],
              parts: last?.role === 'assistant' ? last.parts : [],
            }),
          ),
      );
    },
    onStepEnd: async ({ responseMessage }) => {
      try {
        await persistTurnMessage({
          req: turnReq,
          chatId,
          message: responseMessage,
          createdAt: replyCreatedAt,
        });

        if (!hasPendingParts(responseMessage)) return;

        lease.stop();

        awaiting = await releaseTurn({ req: turnReq, claim, state: 'awaiting' });
      } catch (error) {
        checkpointFailure.abort(error);
      }
    },
    onEnd: async ({ responseMessage, isAborted, outcome }) => {
      lease.stop();

      const saved = responseMessage.parts.length > 0;

      try {
        if (saved) {
          await persistAssistantMessage({
            req: turnReq,
            chatId,
            createdAt: replyCreatedAt,
            message: awaiting
              ? responseMessage
              : { ...responseMessage, parts: repairInterruptedParts(responseMessage.parts) },
            history: uiMessages,
            mainModel,
          });
        }
      } finally {
        if (!awaiting && (await releaseTurn({ req: turnReq, claim, state: 'idle' }))) {
          await promoteQueuedMessage({ req: turnReq, chatId });
        }
      }

      const ended: TurnOutcome = awaiting
        ? 'awaiting'
        : failed || outcome.status === 'failed' || checkpointFailure.signal.aborted
          ? 'failed'
          : isAborted || outcome.status === 'aborted' || signals.some(({ aborted }) => aborted)
            ? 'stopped'
            : 'completed';

      await afterTurn(ended, saved ? responseMessage : undefined);
    },
  });

  const [uiMessageStream, persisted] = stream.tee();

  const persistence = consumeStream({
    stream: persisted,
    onError: (error) => {
      throw error;
    },
  });

  void persistence.catch(() => {});

  return { result, uiMessageStream, persistence };
}
