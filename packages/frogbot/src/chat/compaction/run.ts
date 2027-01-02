import type { LanguageModelMiddleware, ModelMessage, ToolSet, UIMessage } from 'ai';
import { generateId } from 'ai';
import { convertToLanguageModelPrompt, createDefaultDownloadFunction } from 'ai/internal';

import type { TurnContext, TurnContextFilter } from '../../agents/context/store.js';
import { actorKey, contextActor, resolveTurnContexts } from '../../agents/context/store.js';
import type { CacheTtl } from '../../agents/promptCache.js';
import {
  cacheTtl,
  coreBreakpoints,
  markLastMessage,
  withoutAnyCacheControl,
} from '../../agents/promptCache.js';
import { aiErrorText } from '../../ai/aiError.js';
import { resolveModelInputs } from '../../ai/modelInputs.js';
import type { SanitizedAIConfig } from '../../ai/types.js';
import type { DocID } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { CompactionInput } from '../../memory/agent.js';
import type { MemoryCompactionTurn } from '../../memory/types.js';
import type { AnyTool } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { ToolFileCache } from '../../uploads/toolFiles.js';
import { SENT_MESSAGES } from '../collections/messages.js';
import { toAgentModelMessages } from '../modelInput/toAgentModelMessages.js';
import { toModelInput } from '../modelInput/toModelInput.js';
import { messagesConfig, type TurnMessageDocument } from '../turn/messages.js';
import { compactionCeiling } from './ceiling.js';
import { checkpointMessage } from './checkpoint.js';
import { estimateModelMessages, estimateUIMessages } from './estimate.js';
import type { CompactionPartData } from './history.js';
import { beforeLatestCompaction, compactedHistory, replayHistory } from './history.js';
import { isOverflowError } from './overflow.js';
import type { CompactedHistory } from './split.js';
import { splitHistory } from './split.js';
import type { CompactionEvent } from './stream.js';
import { summarize } from './summarize.js';
import { type ProviderPrompt, smallerToolPrompt } from './toolOutput.js';
import { contextWindow } from './window.js';

/** What a chat run needs to compact: the chat's stored messages and where to send parts. */
export type CompactionOptions = {
  history: UIMessage[];
  emit: (event: CompactionEvent) => void;
};

export type CompactionRun = {
  req: FrogBotRequest;
  chatId: DocID;
  config: SanitizedAIConfig;
  tools: ToolSet;
  /** Read the files tools showed the model as a trusted run does. */
  overrideAccess: boolean;
  /** The run's cache of those files, so a compaction doesn't read them again. */
  toolFiles: ToolFileCache;
  emit: CompactionOptions['emit'];
  abortSignal?: AbortSignal;
  history: CompactedHistory;
  /** Stored replies measured before the latest compaction, so not a starting estimate. */
  stale: ReadonlySet<string>;
  /** The model messages the step's input starts with: the checkpointed history. */
  prefix?: ModelMessage[];
  /** How many of the SDK's carried messages are the prefix it was last given. */
  sdkPrefixLength: number;
  /** Whether the SDK's carried messages already start with `prefix`. */
  prefixSent: boolean;
  /** The step's messages after the prefix. */
  rest: ModelMessage[];
  shape: (messages: ModelMessage[]) => ModelMessage[];
  /** Started with the messages about to be summarized, before the summary is requested. */
  beforeCompaction?: (input: CompactionInput) => void;
  /** The turn contexts in the history, by message ID, so a compaction replays them without reading them again. */
  contexts?: Map<string, TurnContext>;
  /** Refreshes the baseline before replay, including the system messages for a provider retry. */
  rebuild?: () => Promise<{ instructions: string[]; filter: TurnContextFilter }>;
  step: number;
  model: string;
  overflowRetried: boolean;
  /** Tool results shortened after the provider rejected an exchange with no older history. */
  shortenedCalls?: ReadonlySet<string>;
  /** The run's base prompt cache TTL, which the overflow retry's breakpoint keeps. */
  cacheTtl: CacheTtl;
};

type MeasuredStep = {
  usage: { inputTokens?: number };
  response: { messages: readonly ModelMessage[] };
};

export function createCompactionRun({
  req,
  chatId,
  config,
  tools,
  options,
  abortSignal,
  beforeCompaction,
  cacheTtl = '5m',
  overrideAccess = false,
  toolFiles = new Map(),
}: {
  req: FrogBotRequest;
  chatId: DocID;
  config: SanitizedAIConfig;
  tools: ToolSet;
  options: CompactionOptions;
  abortSignal?: AbortSignal;
  beforeCompaction?: CompactionRun['beforeCompaction'];
  cacheTtl?: CacheTtl;
  overrideAccess?: boolean;
  toolFiles?: ToolFileCache;
}): CompactionRun {
  return {
    ...(beforeCompaction ? { beforeCompaction } : {}),
    req,
    chatId,
    config,
    tools,
    overrideAccess,
    toolFiles,
    emit: options.emit,
    abortSignal,
    history: compactedHistory(options.history),
    stale: beforeLatestCompaction(options.history),
    sdkPrefixLength: 0,
    prefixSent: true,
    rest: [],
    shape: (messages) => messages,
    step: 0,
    model: '',
    overflowRetried: false,
    cacheTtl,
  };
}

function retryMessages(run: CompactionRun): ModelMessage[] {
  const shaped = run.shape([...run.prefix!, ...run.rest]);

  return coreBreakpoints(shaped).tail
    ? markLastMessage(shaped, cacheTtl(shaped, run.cacheTtl))
    : shaped.map(withoutAnyCacheControl);
}

/**
 * Builds a step's messages: the run's prefix, then everything the SDK carried after the prefix it
 * was last given, then `steered`. When the estimate reaches the model's ceiling, the prefix is
 * compacted first, so this run's replies, tool results and steered messages are never summarized.
 */
export async function compactionStep({
  run,
  messages,
  initialMessages,
  steps,
  stepNumber,
  model,
  steered,
  shape,
}: {
  run: CompactionRun;
  messages: ModelMessage[];
  initialMessages: ModelMessage[];
  steps: readonly MeasuredStep[];
  stepNumber: number;
  model: string;
  steered: ModelMessage[];
  shape: CompactionRun['shape'];
}): Promise<ModelMessage[]> {
  if (run.prefix === undefined) {
    run.prefix = initialMessages;
    run.sdkPrefixLength = initialMessages.length;
  }

  run.step = stepNumber;
  run.model = model;
  run.shape = shape;
  run.rest = [...messages.slice(run.sdkPrefixLength), ...steered];

  const { auto, buffer } = run.config.compaction;
  const ceiling = auto
    ? compactionCeiling({ window: contextWindow({ config: run.config, model }), buffer })
    : undefined;

  if (ceiling !== undefined && (await estimate({ run, steps, steered })) >= ceiling) {
    await compact(run, 'auto');
  }

  const stepMessages = run.prefixSent
    ? steered.length === 0
      ? messages
      : [...messages, ...steered]
    : [...run.prefix, ...run.rest];

  run.prefixSent = true;
  run.sdkPrefixLength = run.prefix.length;

  return stepMessages;
}

/**
 * Summarizes the run's older history and makes the checkpoint the new prefix. Emits the part as
 * `running`, then `completed` or `failed`. Returns the refreshed system messages when compacted.
 */
export async function compact(
  run: CompactionRun,
  reason: CompactionPartData['reason'],
): Promise<{ instructions: string[] } | undefined> {
  const split = splitHistory(run.history, run.config.compaction.keep);

  if (split.older.length === 0) return undefined;

  const id = generateId();
  const emit = (data: CompactionPartData) =>
    run.emit({ step: run.step, part: { type: 'data-compaction', id, data } });

  emit({ status: 'running', reason });

  try {
    const { inputs, provider } = resolveModelInputs({ config: run.config, model: run.model });
    const older = await convert(run, split.older);

    run.beforeCompaction?.({
      chatId: run.chatId,
      ...(run.abortSignal ? { abortSignal: run.abortSignal } : {}),
      messages: older,
      turns: () => compactionTurns(run, split.older),
    });

    const summary = await summarize({
      req: run.req,
      model: run.model,
      messages: toModelInput({
        messages: older,
        inputs,
        provider,
        hashes: new Map(),
      }),
      update: run.history.checkpoint !== undefined,
      abortSignal: run.abortSignal,
    });

    run.history = {
      checkpoint: checkpointMessage({ id, summary: summary.text }),
      messages: split.kept,
    };

    const rebuilt = await run.rebuild?.();

    run.prefix = resolveTurnContexts(
      await convert(
        run,
        await replayHistory({
          req: run.req,
          chatId: run.chatId,
          history: run.history,
          ...(run.contexts ? { contexts: run.contexts } : {}),
        }),
      ),
      rebuilt?.filter ?? { readable: new Set() },
    );

    run.prefixSent = false;

    emit({
      status: 'completed',
      reason,
      summary: summary.text,
      tokens: summary.tokens,
      keepFrom: split.keepFrom,
    });

    return { instructions: rebuilt?.instructions ?? [] };
  } catch (error) {
    if (run.abortSignal?.aborted) {
      emit({ status: 'failed', reason, error: 'Compaction stopped.' });

      throw error;
    }

    const failure = isFrogBotError(error)
      ? error
      : frogbotError('turn.compaction-failed', {
          detail: `Compaction failed. ${
            aiErrorText({ error, model: run.model, config: run.config }) ??
            'The summary request did not complete.'
          }`,
          cause: error,
        });

    emit({ status: 'failed', reason, error: failure.message });

    throw failure;
  }
}

/**
 * Retries one rejected step after compaction. If there is no older history, the retry can
 * shorten large tool results instead. Any later rejection ends the run.
 */
export function overflowRetry(
  run: CompactionRun,
  tools: readonly AnyTool[] = [],
): LanguageModelMiddleware {
  const retry = async <T>(
    call: () => PromiseLike<T>,
    again: (prompt: ProviderPrompt) => PromiseLike<T>,
    prompt: ProviderPrompt,
    supportedUrls: Record<string, RegExp[]> | PromiseLike<Record<string, RegExp[]>>,
    provider: string,
  ): Promise<T> => {
    if (run.shortenedCalls) {
      const carried = smallerToolPrompt(prompt, tools, run.shortenedCalls);

      return carried ? again(carried.prompt) : call();
    }

    try {
      return await call();
    } catch (error) {
      if (run.overflowRetried || run.abortSignal?.aborted || !isOverflowError(error)) throw error;

      run.overflowRetried = true;

      const rebuilt = await compact(run, 'auto');

      if (!rebuilt) {
        const smaller = smallerToolPrompt(prompt, tools);

        if (!smaller) throw error;

        run.shortenedCalls = smaller.calls;

        return again(smaller.prompt);
      }

      const first = prompt.findIndex(({ role }) => role !== 'system');
      const stale = first < 0 ? prompt : prompt.slice(0, first);
      const { instructions } = rebuilt;
      const system = stale.map((message, index) =>
        message.role === 'system' && instructions[index] !== undefined
          ? { ...message, content: instructions[index] }
          : message,
      );

      const messages = await convertToLanguageModelPrompt({
        prompt: {
          instructions: undefined,
          messages: retryMessages(run),
        },
        supportedUrls: await supportedUrls,
        download: createDefaultDownloadFunction(),
        abortSignal: run.abortSignal,
        provider: provider.split('.')[0],
      });

      return again([...system, ...messages]);
    }
  };

  return {
    specificationVersion: 'v4',
    wrapGenerate: ({ doGenerate, params, model }) =>
      retry(
        doGenerate,
        (prompt) => model.doGenerate({ ...params, prompt }),
        params.prompt,
        model.supportedUrls,
        model.provider,
      ),
    wrapStream: ({ doStream, params, model }) =>
      retry(
        doStream,
        (prompt) => model.doStream({ ...params, prompt }),
        params.prompt,
        model.supportedUrls,
        model.provider,
      ),
  };
}

function convert(run: CompactionRun, messages: UIMessage[]): Promise<ModelMessage[]> {
  return toAgentModelMessages({
    req: run.req,
    messages,
    chatId: run.chatId,
    model: run.model,
    tools: run.tools,
    onUnavailable: 'marker',
    overrideAccess: run.overrideAccess,
    toolFiles: run.toolFiles,
  });
}

async function compactionTurns(
  run: CompactionRun,
  messages: UIMessage[],
): Promise<MemoryCompactionTurn[]> {
  const ids = messages.flatMap(({ id, role }) => (role === 'user' ? [id] : []));
  const { docs } = await run.req.frogbot.find({
    collection: messagesConfig(run.req).messagesSlug,
    where: { and: [{ chat: { equals: run.chatId } }, { id: { in: ids } }] },
    select: { author: true },
    pagination: false,
    depth: 0,
    req: run.req,
    overrideAccess: true,
  });

  const authors = new Map(
    (docs as Pick<TurnMessageDocument, 'id' | 'author'>[]).map(({ id, author }) => [
      String(id),
      author ?? null,
    ]),
  );

  const groups = messages.reduce<UIMessage[][]>((turns, message) => {
    if (message.role === 'user' || turns.length === 0) turns.push([]);

    turns.at(-1)!.push(message);

    return turns;
  }, []);

  const actor = contextActor(run.req);

  return Promise.all(
    groups.map(async (group) => {
      const author = authors.get(group[0].id) ?? null;

      return {
        author,
        own: author !== null && actor !== undefined && actorKey(author) === actor,
        messages: await convert(run, group),
      };
    }),
  );
}

async function estimate({
  run,
  steps,
  steered,
}: {
  run: CompactionRun;
  steps: readonly MeasuredStep[];
  steered: ModelMessage[];
}): Promise<number> {
  const previous = steps.at(-1);
  const measured = previous?.usage.inputTokens;

  if (previous && measured !== undefined) {
    return measured + estimateModelMessages([...previous.response.messages, ...steered]);
  }

  const rest = estimateModelMessages(run.rest);
  const anchor = previous ? undefined : await newestMeasuredReply(run);
  const index =
    anchor && !run.stale.has(anchor.id)
      ? run.history.messages.findIndex(({ id }) => id === anchor.id)
      : -1;

  const tokens = anchor?.usage?.lastStepInputTokens;

  if (index < 0 || tokens === undefined || tokens === null) {
    return estimateModelMessages(run.prefix!) + rest;
  }

  const message = run.history.messages[index];
  const lastStep = message.parts.findLastIndex(({ type }) => type === 'step-start');

  return (
    tokens +
    estimateUIMessages([
      { parts: message.parts.slice(Math.max(lastStep, 0)) },
      ...run.history.messages.slice(index + 1),
    ]) +
    rest
  );
}

async function newestMeasuredReply(run: CompactionRun): Promise<TurnMessageDocument | undefined> {
  const { docs } = await run.req.frogbot.find({
    collection: messagesConfig(run.req).messagesSlug,
    where: {
      and: [
        { chat: { equals: run.chatId } },
        { role: { equals: 'assistant' } },
        SENT_MESSAGES,
        { 'usage.lastStepInputTokens': { exists: true } },
      ],
    },
    sort: ['-createdAt', '-id'],
    limit: 1,
    depth: 0,
    req: run.req,
    overrideAccess: true,
  });

  return docs[0] as TurnMessageDocument | undefined;
}
