import type { UIMessage, UIMessageChunk } from 'ai';
import { consumeStream, createUIMessageStream, generateId, toUIMessageStream } from 'ai';

import { withAgentAccessChecked } from '../../agents/service.js';
import type { AgentInstance, AgentSelection, AgentStreamResult } from '../../agents/types.js';
import { aiErrorText } from '../../ai/aiError.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import { isClientTool } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { toCompactedModelMessages } from '../compaction/history.js';
import { createCompactionParts } from '../compaction/stream.js';
import { createMessageUsage, persistAssistantMessage } from '../messagePersistence.js';
import { toolErrorText } from '../toolErrorText.js';
import { detachedRequest } from './detachedRequest.js';
import { trackLocalTurn } from './drain.js';
import { openTurnEventLog, type TurnEventLog } from './events.js';
import {
  findMessage,
  hasPendingParts,
  persistTurnMessage,
  repairInterruptedParts,
} from './messages.js';
import { releaseIdleTurn } from './releaseIdleTurn.js';
import { createReplyStream } from './replyStream.js';
import { assertStoredSelection } from './selection.js';
import { toolSources } from './sources.js';
import { recordStartedCalls } from './startedCalls.js';
import { handOverTurn, holdsClaim, holdTurn, releaseTurn } from './state.js';
import { runSummaries } from './summaries.js';
import type { TurnOutcome } from './threadStatus.js';
import { turnWatchdog } from './timeouts.js';
import { liveToolOutput } from './toolOutput.js';
import type { ClientToolsOption, TurnClaim } from './types.js';
import { usesJobTurns } from './usesJobTurns.js';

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
  /** Stops the turn when it aborts, such as a JSON request's `req.signal`. */
  abortSignal?: AbortSignal;
  /**
   * The turn outlives its request: only Stop, the agent's `turn` timeouts or a lost lease end it
   * early. Default: `true` without an `abortSignal`.
   */
  detached?: boolean;
  onError?: (error: unknown) => string;
  /** Set on a job turn that resumed: its first model call ends with the restart note. */
  resumed?: true;
  /**
   * Set on a turn its `frogbot-run-turn` job runs. Each tool call is recorded before it runs. A
   * draining server hands the turn over when it outlasts the drain: cut off with its calls
   * unrepaired, and its lease given up for another server.
   */
  job?: true;
};

/**
 * How a turn ended: it `finished`, waits on a person (`awaiting`), someone `stopped` it, it ended
 * on an `error`, or it was cut off (`interrupted`) by a lost lease or an abort.
 */
export type TurnEnd = 'finished' | 'awaiting' | 'stopped' | 'error' | 'interrupted';

const END_OUTCOMES: Record<TurnEnd, TurnOutcome> = {
  finished: 'completed',
  awaiting: 'completed',
  stopped: 'stopped',
  error: 'failed',
  interrupted: 'stopped',
};

export type TurnStream = {
  result: AgentStreamResult;
  uiMessageStream: ReadableStream<UIMessageChunk>;
  persistence: Promise<void>;
  /** Settles once the turn is saved and released. */
  ended: Promise<TurnEnd>;
};

export const TURN_ERROR_MESSAGE =
  'Something went wrong generating a reply. Check the terminal for details.';

export function allClientTools(agent: AgentInstance): ClientToolsOption {
  return {
    kinds: [
      ...new Set((agent.config.tools ?? []).filter(isClientTool).map((tool) => tool.client.kind)),
    ],
    approval: true,
  };
}

export async function streamTurn({
  req: requestReq,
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
  detached = !abortSignal,
  onError,
  resumed,
  job,
}: StreamTurnProps): Promise<TurnStream> {
  const chatId = claim.chatId;
  const turnReq = await requestReq.frogbot.createRequest({
    user: requestReq.user,
    context: requestReq.context,
  });

  const lease = holdTurn({ req: turnReq, claim });
  const watchdog = detached ? turnWatchdog(agent.config.turn) : undefined;
  const checkpointFailure = new AbortController();
  const handover = new AbortController();
  const turnSignal = AbortSignal.any([
    lease.signal,
    checkpointFailure.signal,
    handover.signal,
    ...(abortSignal ? [abortSignal] : []),
    ...(watchdog ? [watchdog.signal] : []),
  ]);

  const req = detachedRequest(requestReq, turnSignal);

  const endHold = () => {
    lease.stop();
    watchdog?.stop();
  };

  const releaseIdle = (outcome: TurnOutcome) =>
    releaseIdleTurn({ req: turnReq, claim, lease, outcome });

  const last = uiMessages.at(-1);
  const messageId = last?.role === 'assistant' ? last.id : generateId();
  const replyCreatedAt =
    (last?.role === 'assistant'
      ? (await findMessage({ req: turnReq, id: last.id }))?.createdAt
      : undefined) ?? new Date(Date.now() + 2).toISOString();

  const runId = generateId();
  let result: AgentStreamResult;
  let mainModel: string;
  let log: TurnEventLog;
  const compaction = createCompactionParts();
  const toolOutput = liveToolOutput();
  const startedCalls = job ? recordStartedCalls({ req: turnReq, claim }) : undefined;

  try {
    log = await openTurnEventLog({
      req: turnReq,
      claim,
      messageId,
      continues: last?.role === 'assistant',
    });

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
      overrideAccess,
    });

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
        compaction: { history: uiMessages, emit: compaction.emit },
        humanPaced: true,
        onToolActivity: (activity) => {
          toolOutput.sink(activity);
          watchdog?.tool(activity);
        },
        ...(startedCalls ? { onToolStart: startedCalls.start } : {}),
        ...(autoApprove === undefined ? {} : { autoApprove }),
        ...(remember === false ? { remember } : {}),
        ...(resumed ? { resumed } : {}),
      }),
      abortSignal: turnSignal,
    });
  } catch (error) {
    endHold();
    await releaseIdle(lease.stopped() || turnSignal.aborted ? 'stopped' : 'failed');

    throw error;
  }

  let awaiting = false;
  let failed = false;
  let superseded = false;

  let lastStepInputTokens: number | undefined;

  const source = result.stream
    .pipeThrough(
      new TransformStream({
        transform: (part, controller) => {
          watchdog?.part(part);

          if (part.type === 'error') {
            failed = true;
            controller.error(part.error);

            return;
          }

          if (part.type === 'abort' && watchdog?.signal.aborted) {
            controller.error(watchdog.signal.reason);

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
        },
        ...(last?.role === 'assistant' ? { resumed: last } : {}),
      }),
    );

  const holdsTurn = async () => {
    superseded ||= !(await holdsClaim({ req: turnReq, claim }));

    return !superseded;
  };

  let endTurn!: (end: TurnEnd) => void;
  const ended = new Promise<TurnEnd>((resolve) => {
    endTurn = resolve;
  });

  const describeError =
    onError ??
    ((error: unknown) =>
      aiErrorText({ error, model: mainModel, config: req.frogbot.config.ai }) ??
      (isFrogBotError(error) && error.code !== 'internal' ? error.message : TURN_ERROR_MESSAGE));

  const errorCodes = new Map<string, string>();

  const errorText = (error: unknown) => {
    const text = describeError(error);

    if (isFrogBotError(error) && error.code !== 'internal') errorCodes.set(text, error.code);

    return text;
  };

  const reply = createUIMessageStream({
    generateId: () => messageId,
    onError: errorText,
    execute: ({ writer }) => {
      writer.write({ type: 'data-turn', transient: true, data: { turnId: claim.attempt } });
      toolOutput.attach(writer);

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
                  ? {
                      usage: createMessageUsage(part.totalUsage, mainModel, lastStepInputTokens),
                      finishReason: part.finishReason,
                    }
                  : undefined,
            }),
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
  });

  const stream = createReplyStream({
    originalMessages: uiMessages,
    generateId: () => messageId,
    onError: errorText,
    execute: ({ writer }) =>
      writer.merge(
        reply
          .pipeThrough(
            new TransformStream<UIMessageChunk, UIMessageChunk>({
              transform: (chunk, controller) => {
                const code = chunk.type === 'error' ? errorCodes.get(chunk.errorText) : undefined;
                const coded = code ? { ...chunk, code } : chunk;

                if (chunk.type === 'error') failed = true;

                controller.enqueue(coded);
              },
            }),
          )
          .pipeThrough(log.tap()),
      ),
    onStepEnd: async ({ responseMessage }) => {
      try {
        const saved = await persistTurnMessage({
          req: turnReq,
          chatId,
          message: responseMessage,
          createdAt: replyCreatedAt,
          fence: holdsTurn,
        });

        if (!saved) {
          checkpointFailure.abort(
            frogbotError('turn.in-progress', 'Another runner took the turn.'),
          );

          return;
        }

        startedCalls?.stepSaved();

        if (!hasPendingParts(responseMessage)) return;

        endHold();
        await log.drain();

        awaiting = await releaseTurn({ req: turnReq, claim, state: 'awaiting' });
      } catch (error) {
        checkpointFailure.abort(error);
      }
    },
    onEnd: async ({ responseMessage }) => {
      endHold();

      if (handover.signal.aborted && !awaiting) {
        await log.drain();

        await handOverTurn({ req: turnReq, claim }).catch((error: unknown) => {
          req.frogbot.logger.error({ err: error, chatId }, '[frogbot] Failed to hand a turn over.');
        });

        endTurn('interrupted');

        return;
      }

      try {
        if (responseMessage.parts.length > 0) {
          await persistAssistantMessage({
            req: turnReq,
            chatId,
            createdAt: replyCreatedAt,
            ...(awaiting ? {} : { fence: holdsTurn }),
            message: awaiting
              ? responseMessage
              : { ...responseMessage, parts: repairInterruptedParts(responseMessage.parts) },
            history: uiMessages,
            mainModel,
          });
        }
      } finally {
        await log.drain();

        const end: TurnEnd = awaiting
          ? 'awaiting'
          : superseded
            ? 'interrupted'
            : lease.stopped()
              ? 'stopped'
              : failed
                ? 'error'
                : turnSignal.aborted
                  ? 'interrupted'
                  : 'finished';

        if (!awaiting && !superseded) await releaseIdle(END_OUTCOMES[end]);

        endTurn(end);
      }
    },
  });

  const [uiMessageStream, persisted] = stream.tee();

  const persistence = consumeStream({
    stream: persisted,
    onError: (error) => {
      throw error;
    },
  });

  void persistence.catch(() => endTurn('error'));

  if (usesJobTurns(req.frogbot.config)) {
    trackLocalTurn({
      turnId: claim.attempt,
      ended,
      ...(job
        ? {
            handOver: () =>
              handover.abort(frogbotError('turn.in-progress', 'The server is shutting down.')),
          }
        : {}),
    });
  }

  return { result, uiMessageStream, persistence, ended };
}
