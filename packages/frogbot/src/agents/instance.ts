import type { Gateway, GatewayOperation } from '@frogbotai/gateway';
import type {
  AgentCallParameters,
  AgentStreamParameters,
  ModelMessage,
  TextStreamPart,
  ToolLoopAgentSettings,
  ToolSet,
  UIMessage,
} from 'ai';
import { generateId, ToolLoopAgent, wrapLanguageModel } from 'ai';

import { toHookUsage } from '../ai/hooks.js';
import { logUsage } from '../ai/logUsage.js';
import { resolveModelInputs } from '../ai/modelInputs.js';
import { resolveModelDefaultReasoning } from '../ai/reasoning.js';
import { resolveModel } from '../ai/resolve.js';
import type { AIOutput, SanitizedAIConfig } from '../ai/types.js';
import { resolveChatContext } from '../chat/chatContext.js';
import {
  compactedHistory,
  compactionEpoch,
  toCompactedModelMessages,
} from '../chat/compaction/history.js';
import type { CompactionRun } from '../chat/compaction/run.js';
import { compactionStep, createCompactionRun, overflowRetry } from '../chat/compaction/run.js';
import type { CompactionParts } from '../chat/compaction/stream.js';
import { createCompactionParts } from '../chat/compaction/stream.js';
import { generateMessage } from '../chat/generateMessage.js';
import { persistAssistantMessage } from '../chat/messagePersistence.js';
import { reasoningAuthor, stepReasoning } from '../chat/modelInput/foreignReasoning.js';
import { sortToolKeys } from '../chat/modelInput/sortKeys.js';
import { toAgentModelMessages } from '../chat/modelInput/toAgentModelMessages.js';
import type { AttachmentHashes } from '../chat/modelInput/toModelInput.js';
import { toModelInput } from '../chat/modelInput/toModelInput.js';
import { actorFromRequest } from '../chat/turn/actor.js';
import { hostTurn, isRunningElsewhere, runsAsJob } from '../chat/turn/hostTurn.js';
import { messagesConfig, repairInterruptedParts } from '../chat/turn/messages.js';
import { promoteSteerMessages } from '../chat/turn/queue.js';
import { releaseIdleTurn } from '../chat/turn/releaseIdleTurn.js';
import { assertStoredSelection } from '../chat/turn/selection.js';
import { holdTurn } from '../chat/turn/state.js';
import type { TurnStream } from '../chat/turn/streamTurn.js';
import type { TurnOutcome } from '../chat/turn/threadStatus.js';
import { validateChatMessages } from '../chat/validateMessages.js';
import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import type { FrogBot } from '../frogbot.js';
import { transactionEnded } from '../jobs/transactions.js';
import { bindMCPConnections, type MCPConnections } from '../mcp/connections.js';
import { resolveMCPTools } from '../mcp/tools.js';
import type { CompactionInput } from '../memory/agent.js';
import { startAfterTurn, startBeforeCompaction } from '../memory/agent.js';
import { lastUserIndex, recallHits, recallMemories, withRecalled } from '../memory/prompt.js';
import { markMemoryAgentRun, memoryRun } from '../memory/run-context.js';
import { canUseTool, NO_TOOL_ACCESS } from '../tools/access.js';
import type { ToolApprovalOption } from '../tools/approval.js';
import { resolveToolApproval, toApprovalStatus } from '../tools/approval.js';
import { chatVMId } from '../tools/coding/vm.js';
import type { ToolCtx } from '../tools/types.js';
import { isClientTool } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import type { ToolFileCache } from '../uploads/toolFiles.js';
import { loadToolFiles, toolFilesToUser } from '../uploads/toolFiles.js';
import { askDepthLimit, consultChain } from './askAgent/chain.js';
import { usableAskTargets } from './askAgent/targets.js';
import { ASK_AGENT_SLUG, askAgentTool } from './askAgent/tool.js';
import { agentCallSettings } from './callSettings.js';
import type { BuildSections } from './context/chat.js';
import { rebuildBaseline, startChatContext } from './context/chat.js';
import { noticeRule, promptSections, renderSections } from './context/sections.js';
import type { ChatBaseline, TurnContextFilter } from './context/store.js';
import {
  isTurnContext,
  resolveTurnContexts,
  saveTurnContext,
  scopeKey,
  turnContextsOf,
} from './context/store.js';
import type { CacheTtl } from './promptCache.js';
import {
  cachedInstructions,
  cacheTtl,
  coreBreakpoints,
  markLastMessage,
  plainInstructions,
  runCacheTtl,
  systemCacheTtl,
  withoutAnyCacheControl,
} from './promptCache.js';
import { loadRepoContext } from './repo/block.js';
import { deliveredIn, deliveryKey } from './repo/nested.js';
import { repoContextOn } from './repo/option.js';
import type { ResolvedAgentSelection } from './service.js';
import {
  assertAgentAccess,
  isAgentAccessChecked,
  userDefaultModel,
  withAgentAccessChecked,
} from './service.js';
import { findThreadParent } from './threads/chats.js';
import { START_THREAD_SLUG, startThreadTool, THREAD_TOOL_SLUGS } from './threads/tools.js';
import { toAISDKTools, toAISDKToolsContext } from './tools.js';
import type {
  AgentCallOptions,
  AgentGenerateOpts,
  AgentGenerateResult,
  AgentInstance,
  AgentSelection,
  AgentStreamMessage,
  AgentStreamMessageOpts,
  AgentStreamMessageQueuedResult,
  AgentStreamMessageResult,
  AgentStreamMessageRunningResult,
  AgentStreamMessageStartedResult,
  AgentStreamOpts,
  AgentStreamResult,
  SanitizedAgentConfig,
} from './types.js';

/** The note a resumed job turn's first model call ends with. It is never stored. */
export const RESTART_NOTE =
  'The server restarted while you were working. Continue from where you left off without repeating completed work.';

export type AgentInstanceDeps = {
  gateway: Gateway;
  config: SanitizedAIConfig;
  frogbot: FrogBot;
  mcp: MCPConnections;
};

type AgentRun = {
  op: GatewayOperation;
  selection: ResolvedAgentSelection;
  promptModel: string;
  models: string[];
  hashes: AttachmentHashes;
  toolFiles: ToolFileCache;
  mcpTools: ToolSet;
  mcpApprovals: ReadonlyMap<string, ToolApprovalOption>;
  runTools: ToolSet;
  autoApprove: boolean;
  denied: ReadonlySet<string>;
  compaction?: CompactionRun;
  recalled?: Promise<ModelMessage | undefined>;
  instructions?: string;
  instructionsTail?: string[];
  baseline?: ChatBaseline;
  turnContext?: ModelMessage;
  cacheTtl: CacheTtl;
  abortSignal?: AbortSignal;
};

export function createAgentInstance(
  agentConfig: SanitizedAgentConfig,
  deps: AgentInstanceDeps,
): AgentInstance {
  const { gateway, config, frogbot } = deps;
  const clientTools = (agentConfig.tools ?? []).filter(isClientTool);
  const clientToolSlugs = new Set(clientTools.map(({ slug }) => slug));
  const clientSteps = new WeakSet<ModelMessage[]>();
  const tools = toAISDKTools(agentConfig.tools, {
    skip: (messages) => clientSteps.has(messages),
  });

  const mcpServers = agentConfig.mcp ?? [];
  const toolSlugs = new Set(Object.keys(tools));
  const approvals = new Map(
    (agentConfig.tools ?? []).flatMap((tool) =>
      !isClientTool(tool) && tool.approval !== undefined && tool.approval !== false
        ? [[tool.slug, tool.approval] as const]
        : [],
    ),
  );

  const asks = approvals.size > 0 || mcpServers.some((server) => server.tools !== undefined);

  const guardedTools = (agentConfig.tools ?? []).filter(
    (tool) => !isClientTool(tool) && tool.access !== undefined,
  );

  const deniedTools = async ({ req, agent }: { req: FrogBotRequest; agent: ToolCtx['agent'] }) => {
    const allowed = await Promise.all(
      guardedTools.map((tool) => canUseTool({ tool, req, agent, logger: frogbot.logger })),
    );

    return new Set(guardedTools.filter((_, index) => !allowed[index]).map(({ slug }) => slug));
  };

  const runAskTool = async ({
    req,
    chatId,
    overrideAccess,
  }: {
    req: FrogBotRequest;
    chatId: number | string | undefined;
    overrideAccess: boolean;
  }): Promise<ToolSet[string] | undefined> => {
    if (!(await canAsk({ req, chatId }))) return undefined;

    const [first, ...rest] = await usableAskTargets({
      req,
      slugs: agentConfig.asks ?? [],
      overrideAccess,
    });

    if (!first) return undefined;

    return toAISDKTools([askAgentTool({ targets: [first, ...rest] })], {
      skip: (messages) => clientSteps.has(messages),
    })[ASK_AGENT_SLUG];
  };

  const runStartThreadTool = async (req: FrogBotRequest): Promise<ToolSet[string] | undefined> => {
    const [first, ...rest] = await usableAskTargets({
      req,
      slugs: agentConfig.coordinator?.agents ?? [],
      overrideAccess: false,
    });

    if (!first) return undefined;

    return toAISDKTools([startThreadTool({ targets: [first, ...rest] })], {
      skip: (messages) => clientSteps.has(messages),
    })[START_THREAD_SLUG];
  };

  const runs = new WeakMap<AgentCallOptions, AgentRun>();
  let instance: AgentInstance;

  const agentSettings = <O extends AIOutput = never>(
    output?: O,
  ): ToolLoopAgentSettings<AgentCallOptions, typeof tools, Record<string, unknown>, O> => ({
    id: agentConfig.slug,
    model: gateway.chatModel(resolveModel(agentConfig.model.default, config)),
    tools,
    stopWhen: agentConfig.stopWhen,
    ...(output === undefined ? {} : { output }),
    prepareCall: async ({ options, ...call }) => {
      const history = options.chatId === undefined ? undefined : options.compaction?.history;
      const run = runs.get(options)!;
      const repoContext =
        Boolean(history && frogbot.config.vm) &&
        repoContextOn({
          ...agentConfig,
          tools: (agentConfig.tools ?? []).filter((tool) => !run.denied.has(tool.slug)),
        });

      const repo =
        repoContext && history
          ? { sent: deliveredIn(compactedHistory(history).messages) }
          : undefined;

      const agent = {
        slug: agentConfig.slug,
        runId: options.runId!,
        chatId: options.chatId,
        ...(repo ? { repo } : {}),
      };

      const ctx: ToolCtx = {
        req: options.req!,
        agent: agentConfig.memory ? markMemoryAgentRun(agent) : agent,
        overrideAccess: options.overrideAccess === true,
      };

      const kinds = new Set(options.clientTools?.kinds ?? []);
      const req = options.req!;
      const chatId = options.chatId;
      const mcpToolNames = Object.keys(run.mcpTools);
      const memory = agentConfig.memory ? { req, agent: ctx.agent } : undefined;
      const build: BuildSections = (section) =>
        promptSections({
          config: agentConfig,
          req,
          ...(memory
            ? { memory: { source: memory, ...(section === undefined ? {} : { section }) } }
            : {}),
        });

      const scopes = memory ? await (await memoryRun(memory)).resolved() : [];
      const readable = scopeKey(scopes);
      const contexts = turnContextsOf(call.messages ?? []);
      let filter: TurnContextFilter = { readable: new Set(readable) };

      if (chatId !== undefined && history) {
        const readRepo = repo
          ? () =>
              loadRepoContext({
                req,
                chatId,
                overrideAccess: ctx.overrideAccess,
                appSkills: agentConfig.skills ?? [],
                ...(agentConfig.environment ? { prepare: () => chatVMId(ctx) } : {}),
                ...(run.abortSignal ? { signal: run.abortSignal } : {}),
              })
          : undefined;

        const chat = await startChatContext({
          req,
          agent: agentConfig.slug,
          chatId,
          history,
          contexts,
          scopes,
          build,
          ...(memory
            ? {
                recall: (query, exclude) =>
                  recallHits(memory, query, { exclude, abortSignal: run.abortSignal }),
              }
            : {}),
          repo: readRepo,
        });

        if (repo) {
          const current = [chat.saved?.[1], ...contexts.values()].find(
            (context) => context?.baseline === chat.baseline.id && context.repo,
          )?.repo;

          for (const file of current?.checkouts ?? []) repo.sent.add(deliveryKey(file));
        }

        run.baseline = chat.baseline;
        run.turnContext = chat.turn;
        run.instructions = renderSections(chat.baseline.sections);
        run.instructionsTail = [noticeRule(chat.baseline.id)];
        filter = { baseline: chat.baseline.id, readable: chat.readable, stale: chat.stale };

        if (run.compaction) {
          const compaction = run.compaction;

          const saved = new Map(chat.saved ? [...contexts, chat.saved] : contexts);
          compaction.contexts = saved;

          compaction.rebuild = async () => {
            const baseline = await rebuildBaseline({
              req,
              chatId,
              compaction: compactionEpoch(compaction.history),
              scopes: readable,
              build,
            });

            run.baseline = baseline;
            run.instructions = renderSections(baseline.sections);
            run.instructionsTail = [noticeRule(baseline.id)];
            run.turnContext = undefined;

            if (repo && readRepo) {
              repo.sent.clear();

              const turn = compaction.history.messages.findLast(({ role }) => role === 'user');
              const current = turn && (await readRepo());

              if (turn && current) {
                const context = {
                  baseline: baseline.id,
                  actor: baseline.actor,
                  recalled: saved.get(turn.id)?.recalled,
                  repo: current,
                };

                await saveTurnContext({ req, messageId: turn.id, context });
                saved.set(turn.id, context);

                for (const file of current.checkouts ?? []) repo.sent.add(deliveryKey(file));
              }
            }

            return {
              instructions: [run.instructions, ...run.instructionsTail],
              filter: { ...filter, baseline: baseline.id },
            };
          };
        }
      } else {
        run.instructions = renderSections((await build()).sections);
      }

      return {
        ...call,
        ...(call.messages ? { messages: resolveTurnContexts(call.messages, filter) } : {}),
        instructions: cachedInstructions(run.instructions, run.cacheTtl, run.instructionsTail),
        model: run.op.chatModel(run.selection.model),
        runtimeContext: { agent: ctx.agent },
        ...(mcpToolNames.length === 0 && Object.keys(run.runTools).length === 0
          ? {}
          : { tools: { ...tools, ...run.mcpTools, ...run.runTools } }),
        toolsContext: toAISDKToolsContext(agentConfig.tools, ctx, options),
        ...(clientTools.length === 0 && run.denied.size === 0
          ? {}
          : {
              activeTools: [
                ...(agentConfig.tools ?? [])
                  .filter((tool) =>
                    isClientTool(tool) ? kinds.has(tool.client.kind) : !run.denied.has(tool.slug),
                  )
                  .map(({ slug }) => slug),
                ...mcpToolNames,
              ],
            }),
        toolApproval: async ({ toolCall, messages }) => {
          if (clientToolSlugs.has(toolCall.toolName)) clientSteps.add(messages);

          if (run.denied.has(toolCall.toolName)) return { type: 'denied', reason: NO_TOOL_ACCESS };

          const approval =
            approvals.get(toolCall.toolName) ?? run.mcpApprovals.get(toolCall.toolName);

          if (approval === undefined) return { type: 'not-applicable' };

          const resolved = await resolveToolApproval({
            approval,
            input: toolCall.input,
            req,
            agent: ctx.agent,
            tool: { slug: toolCall.toolName },
            logger: frogbot.logger,
          });

          return toApprovalStatus({
            ...resolved,
            autoApprove: run.autoApprove,
            canAsk: options.clientTools?.approval === true,
          });
        },
        prepareStep: async ({ messages, stepNumber, steps = [], initialMessages = messages }) => {
          const steered =
            chatId === undefined
              ? []
              : await promoteSteerMessages({
                  req,
                  chatId,
                  before: options.replyCreatedAt,
                  actor: actorFromRequest(req),
                });

          const governing = steered.at(-1);

          if (governing) {
            run.selection = await assertStoredSelection({
              agent: instance,
              config,
              selection: governing.selection,
              req,
            });
          }

          run.models[stepNumber] = run.selection.model;

          const { model, variant } = run.selection;
          const callSettings = agentCallSettings({
            agent: agentConfig,
            config,
            model,
            defaults: variant ? undefined : resolveModelDefaultReasoning({ config, model }),
            providerOptions: {
              ...variant?.providerOptions,
              openai: {
                ...variant?.providerOptions?.openai,
                promptCacheKey:
                  chatId === undefined ? `agent:${agentConfig.slug}` : `chat:${chatId}`,
              },
            },
          });

          const steeredMessages =
            steered.length === 0
              ? []
              : await toAgentModelMessages({
                  req,
                  messages: steered.map(({ message }) => message),
                  chatId,
                  model,
                  tools,
                  onUnavailable: 'marker',
                  overrideAccess: ctx.overrideAccess,
                  toolFiles: run.toolFiles,
                });

          const { inputs, provider } = resolveModelInputs({ config, model });
          const chatModel = run.op.chatModel(model);
          const shape = (stepMessages: ModelMessage[]) => {
            const reasoned = stepReasoning({
              messages:
                options?.resumed && stepNumber === 0
                  ? [...stepMessages, { role: 'user', content: RESTART_NOTE }]
                  : stepMessages,
              promptModel: run.promptModel,
              model,
              resolve: (name) => resolveModel(name, config),
            });

            return sortToolKeys(
              toModelInput({
                messages: toolFilesToUser({ messages: reasoned, provider: chatModel.provider }),
                inputs,
                provider,
                hashes: run.hashes,
              }),
            );
          };

          const loaded = await loadToolFiles({
            req,
            messages,
            overrideAccess: ctx.overrideAccess,
            chatId,
            cache: run.toolFiles,
          });

          const loadedInitial =
            initialMessages === messages
              ? loaded
              : await loadToolFiles({
                  req,
                  messages: initialMessages,
                  overrideAccess: ctx.overrideAccess,
                  chatId,
                  cache: run.toolFiles,
                });

          if (memory && stepNumber === 0 && !run.baseline) {
            run.recalled = recallMemories(memory, messages, run.abortSignal);
          }

          const compacted = run.compaction
            ? await compactionStep({
                run: run.compaction,
                messages: loaded,
                initialMessages: loadedInitial,
                steps,
                stepNumber,
                model,
                steered: steeredMessages,
                shape,
              })
            : steeredMessages.length === 0
              ? loaded
              : [...loaded, ...steeredMessages];

          const recalledMessages = withRecalled(
            compacted,
            run.turnContext ?? (await run.recalled),
            lastUserIndex(compacted.slice(0, compacted.length - steeredMessages.length)),
          );

          const middleware = [
            reasoningAuthor(model),
            ...(run.compaction && config.compaction.auto
              ? [overflowRetry(run.compaction, agentConfig.tools)]
              : []),
          ];

          const shaped = shape(recalledMessages);
          const ttl = cacheTtl(shaped, run.cacheTtl);
          const fit = coreBreakpoints(shaped);

          return {
            model: wrapLanguageModel({ model: chatModel, middleware }),
            ...callSettings,
            instructions: fit.system
              ? cachedInstructions(
                  run.instructions!,
                  systemCacheTtl(shaped, run.cacheTtl),
                  run.instructionsTail,
                )
              : plainInstructions(run.instructions!, run.instructionsTail),
            messages: fit.tail ? markLastMessage(shaped, ttl) : shaped.map(withoutAnyCacheControl),
          };
        },
      };
    },
  });

  const baseAgent = new ToolLoopAgent(agentSettings());

  const agentFor = <O extends AIOutput>(
    output?: O,
  ): ToolLoopAgent<AgentCallOptions, typeof tools, Record<string, unknown>, O> =>
    output === undefined ? baseAgent : new ToolLoopAgent(agentSettings(output));

  type Call = AgentCallParameters<AgentCallOptions, typeof tools, Record<string, unknown>>;
  type StreamCall = AgentStreamParameters<AgentCallOptions, typeof tools, Record<string, unknown>>;

  const buildPrompt = async (
    opts: AgentStreamOpts &
      Pick<AgentCallOptions, 'chatId' | 'selection'> & { req: FrogBotRequest },
  ): Promise<{ prompt: string } | { messages: ModelMessage[] }> => {
    if ('prompt' in opts && opts.prompt !== undefined) return { prompt: opts.prompt };

    const messages = opts.messages ?? [];

    if (!messages.some((message) => 'parts' in message)) {
      return { messages: messages as ModelMessage[] };
    }

    const { model } = await assertStoredSelection({
      agent: instance,
      config,
      selection: opts.selection ?? {},
      req: opts.req,
    });

    const props = {
      req: opts.req,
      messages: messages as UIMessage[],
      chatId: opts.chatId,
      model,
      tools,
      onUnavailable: 'marker' as const,
      overrideAccess: opts.overrideAccess === true,
    };

    return {
      messages: await (opts.chatId === undefined
        ? toAgentModelMessages(props)
        : toCompactedModelMessages(props)),
    };
  };

  const buildCall = async (
    opts: AgentStreamOpts & Pick<AgentCallOptions, 'chatId' | 'selection' | 'compaction'>,
    { accessChecked = false }: { accessChecked?: boolean } = {},
  ) => {
    const req = await frogbot.createRequest(opts.req);
    const options: AgentCallOptions = {
      req,
      overrideAccess: opts.overrideAccess === true,
      ...('chatId' in opts && opts.chatId !== undefined ? { chatId: opts.chatId } : {}),
      ...(opts.selection ? { selection: opts.selection } : {}),
      ...(opts.compaction ? { compaction: opts.compaction } : {}),
      ...(opts.autoApprove === undefined ? {} : { autoApprove: opts.autoApprove }),
    };

    return {
      ...(await buildPrompt({ ...opts, req })),
      options: accessChecked ? withAgentAccessChecked(options) : options,
      abortSignal: opts.abortSignal,
    };
  };

  const prepareRun = async <T extends Call>(call: T) => {
    const options = call.options;
    const req = await frogbot.createRequest(options.req);
    const overrideAccess = options.overrideAccess === true;

    if (!overrideAccess && !isAgentAccessChecked(options)) {
      await assertAgentAccess({ req, agent: instance });
    }

    const selection = await assertStoredSelection({
      agent: instance,
      config,
      selection: options.selection ?? {},
      req,
    });

    const runId = options.runId ?? generateId();
    const preparedOptions = { ...options, req, overrideAccess, runId };
    const agent = { slug: agentConfig.slug, runId, chatId: options.chatId };
    const [mcp, denied] = await Promise.all([
      mcpServers.length === 0
        ? { tools: {}, approvals: new Map<string, ToolApprovalOption>() }
        : resolveMCPTools({
            agent: agentConfig.slug,
            servers: mcpServers,
            connections: deps.mcp,
            reserved: toolSlugs,
            abortSignal: call.abortSignal,
            logger: frogbot.logger,
          }),
      overrideAccess ? new Set<string>() : deniedTools({ req, agent }),
    ]);

    const askTool = agentConfig.asks?.length
      ? await runAskTool({ req, chatId: options.chatId, overrideAccess })
      : undefined;

    if (agentConfig.asks?.length && !askTool) denied.add(ASK_AGENT_SLUG);

    const threadParent = agentConfig.coordinator
      ? await findThreadParent({ req, chatId: options.chatId, agent: agentConfig.slug })
      : undefined;

    const startTool = threadParent ? await runStartThreadTool(req) : undefined;

    if (agentConfig.coordinator && !threadParent) {
      for (const slug of THREAD_TOOL_SLUGS) denied.add(slug);
    } else if (agentConfig.coordinator && !startTool) {
      denied.add(START_THREAD_SLUG);
    }

    const op = gateway.operation({
      operation: 'chat.completions',
      model: selection.model,
      context: {
        req,
        agent,
        trackUsage: false,
      },
    });

    const autoApprove =
      options.autoApprove ??
      (asks && options.chatId !== undefined
        ? await readAutoApprove({ req, chatId: options.chatId })
        : false);

    const cacheTtl = runCacheTtl(agentConfig.promptCache?.ttl, options.humanPaced === true);
    const toolFiles: ToolFileCache = new Map();
    const run: AgentRun = {
      op,
      selection,
      promptModel: selection.model,
      models: [],
      hashes: new Map(),
      toolFiles,
      mcpTools: mcp.tools,
      mcpApprovals: mcp.approvals,
      runTools: {
        ...(askTool ? { [ASK_AGENT_SLUG]: askTool } : {}),
        ...(startTool ? { [START_THREAD_SLUG]: startTool } : {}),
      },
      autoApprove,
      denied,
      cacheTtl,
      abortSignal: call.abortSignal,
      ...(options.chatId !== undefined && options.compaction
        ? {
            compaction: createCompactionRun({
              req,
              chatId: options.chatId,
              config,
              tools,
              options: options.compaction,
              abortSignal: call.abortSignal,
              overrideAccess,
              toolFiles,
              ...(agentConfig.memory
                ? {
                    beforeCompaction: (input: CompactionInput) =>
                      startBeforeCompaction(
                        {
                          req,
                          agent: markMemoryAgentRun({
                            slug: agentConfig.slug,
                            chatId: options.chatId,
                          }),
                        },
                        input,
                      ),
                  }
                : {}),
              cacheTtl,
            }),
          }
        : {}),
    };

    runs.set(preparedOptions, run);

    return {
      req,
      runId,
      run,
      call: { ...call, options: preparedOptions },
    };
  };

  const finishSteps = async (
    steps: readonly { finishReason?: string; usage?: unknown }[],
    context: {
      req: FrogBotRequest;
      runId: string;
      chatId?: number | string;
      model: string;
      models: readonly string[];
    },
  ) => {
    for (const [index, step] of steps.entries()) {
      const model = context.models[index] ?? context.model;

      await logUsage({
        phase: 'afterOperation',
        operation: 'chat.completions',
        requestId: `req_${crypto.randomUUID()}`,
        startedAt: Date.now(),
        context: {
          req: context.req,
          agent: {
            slug: agentConfig.slug,
            runId: context.runId,
            chatId: context.chatId,
          },
        },
        otel: {},
        model,
        provider: model.slice(0, model.indexOf('/')),
        finishReason: step.finishReason,
        usage: toHookUsage(step.usage),
        durationMs: 0,
      });
    }
  };

  const afterTurn = (
    call: { prompt?: unknown; messages?: unknown; options: AgentCallOptions },
    response: readonly ModelMessage[],
  ) => {
    if (!agentConfig.memory || call.options.remember === false) return;

    const { req, chatId } = call.options;
    const input: readonly ModelMessage[] =
      typeof call.prompt === 'string'
        ? [{ role: 'user', content: call.prompt }]
        : (((Array.isArray(call.prompt) ? call.prompt : call.messages) as
            ModelMessage[] | undefined) ?? []);

    startAfterTurn({ req: req!, agent: markMemoryAgentRun({ slug: agentConfig.slug, chatId }) }, [
      ...input.filter((message) => !isTurnContext(message)),
      ...response,
    ]);
  };

  const runGenerate = async <O extends AIOutput = never>(
    call: Call,
    output?: O,
  ): Promise<AgentGenerateResult<O>> => {
    const { req, runId, run, call: preparedCall } = await prepareRun(call);
    const { op } = run;
    const model = run.selection.model;
    const userEnd = call.onEnd ?? call.onFinish;
    let unlogged: Parameters<typeof finishSteps>[0] | undefined;

    const logSteps = async () => {
      const steps = unlogged;
      unlogged = undefined;

      if (steps) {
        await finishSteps(steps, {
          req,
          runId,
          chatId: preparedCall.options.chatId,
          model,
          models: run.models,
        });
      }
    };

    await op.start();

    try {
      const result = await agentFor(output).generate({
        ...preparedCall,
        onEnd: async (event) => {
          unlogged = event.steps;

          if (userEnd) await userEnd(event);
        },
      });

      unlogged = result.steps;
      await logSteps();

      await op.finish({
        finishReason: result.finishReason,
        usage: toHookUsage(result.usage),
      });

      afterTurn(preparedCall, result.responseMessages);

      return result;
    } catch (error) {
      await logSteps().catch((logError: unknown) => {
        frogbot.logger.error({ error: logError }, '[frogbot] Failed to log agent run usage.');
      });

      await op.finish({ error });
      throw error;
    }
  };

  const runStream = async <O extends AIOutput = never>(
    call: StreamCall,
    output?: O,
  ): Promise<AgentStreamResult<O>> => {
    const { req, runId, run, call: preparedCall } = await prepareRun(call);
    const { op } = run;
    const model = run.selection.model;

    const userEnd = call.onEnd ?? call.onFinish;
    const finishOperation = (() => {
      let promise: Promise<void> | undefined;

      return (result?: {
        finishReason?: string;
        usage?: ReturnType<typeof toHookUsage>;
        error?: unknown;
      }) => (promise ??= op.finish(result));
    })();

    const abortSignal = preparedCall.abortSignal;
    const finishAbort = () => {
      void finishOperation({
        finishReason: 'abort',
        error: abortSignal?.reason,
      }).catch((error: unknown) => {
        frogbot.logger.error({ error }, '[frogbot] Failed to finalize aborted agent stream.');
      });
    };

    const transforms = call.experimental_transform;

    await op.start();

    if (abortSignal?.aborted) {
      finishAbort();
    } else {
      abortSignal?.addEventListener('abort', finishAbort, { once: true });
    }

    try {
      return await agentFor(output).stream({
        ...preparedCall,
        experimental_transform: [
          ...(Array.isArray(transforms) ? transforms : transforms ? [transforms] : []),
          () =>
            new TransformStream<TextStreamPart<typeof tools>, TextStreamPart<typeof tools>>({
              async transform(part, controller) {
                if (part.type === 'error') {
                  abortSignal?.removeEventListener('abort', finishAbort);

                  await finishOperation({ error: part.error });
                }

                controller.enqueue(part);
              },
            }),
        ],
        onEnd: async (event) => {
          abortSignal?.removeEventListener('abort', finishAbort);

          await finishSteps(event.steps ?? [], {
            req,
            runId,
            chatId: preparedCall.options.chatId,
            model,
            models: run.models,
          });

          await finishOperation({
            finishReason: event.finishReason,
            usage: toHookUsage(event.usage),
          });

          afterTurn(preparedCall, event.responseMessages);

          if (userEnd) {
            await userEnd(event);
          }
        },
      });
    } catch (error) {
      abortSignal?.removeEventListener('abort', finishAbort);
      await finishOperation({ error });
      throw error;
    }
  };

  const aiAgent = {
    version: 'agent-v1' as const,
    id: agentConfig.slug,
    tools,
    generate: runGenerate,
    stream: runStream,
  } as AgentInstance['aiAgent'];

  const generate = async <O extends AIOutput = never>(
    opts: AgentGenerateOpts<O>,
  ): Promise<AgentGenerateResult<O>> => {
    const { chatId, output, model: runModel, reasoning, ...runOpts } = opts;
    const req = await frogbot.createRequest(runOpts.req);
    const overrideAccess = runOpts.overrideAccess === true;

    if (!overrideAccess) await assertAgentAccess({ req, agent: instance });

    const requested = runSelection({ model: runModel, reasoning });

    if (requested) {
      await assertStoredSelection({ agent: instance, config, selection: requested, req });
    }

    const incoming = await toPersistentMessages(runOpts, tools);

    const context = await resolveChatContext({
      req,
      agentSlug: agentConfig.slug,
      chatId,
      incoming,
      tools,
      queue: false,
      via: 'code',
    });

    if (context.status !== 'ready') {
      throw new Error(`[frogbot] Chat '${context.chatId}' could not start a turn.`);
    }

    const { claim, uiMessages } = context;
    const selection = requested ?? context.selection;

    if (
      chatId !== undefined &&
      output === undefined &&
      (await runsAsJob({ agent: instance, req }))
    ) {
      const turn = await hostTurn({
        req,
        agent: instance,
        claim,
        uiMessages,
        selection,
        overrideAccess,
        autoApprove: runOpts.autoApprove,
        abortSignal: runOpts.abortSignal,
        onError: (error) => {
          throw error;
        },
      });

      await turn.persistence;

      return generateResultOf(turn);
    }

    const lease = holdTurn({ req, claim });
    const compaction = createCompactionParts();
    let outcome: TurnOutcome = 'failed';

    try {
      const result = await runGenerate(
        await buildCall(
          {
            messages: uiMessages,
            req,
            overrideAccess,
            chatId: context.chatId,
            selection,
            autoApprove: runOpts.autoApprove,
            compaction: { history: uiMessages, emit: compaction.emit },
            abortSignal: AbortSignal.any([
              lease.signal,
              ...(runOpts.abortSignal ? [runOpts.abortSignal] : []),
            ]),
          },
          { accessChecked: true },
        ),
        output,
      ).catch(async (error: unknown) => {
        await persistCompactionParts({ req, chatId: context.chatId, uiMessages, compaction }).catch(
          (persistError: unknown) => {
            frogbot.logger.error(
              { error: persistError },
              '[frogbot] Failed to save the compaction of a failed run.',
            );
          },
        );

        throw error;
      });

      const model = selection.model ?? (await userDefaultModel({ agent: instance, req }));

      if (model === undefined) {
        throw new Error(
          `[frogbot] Agent '${agentConfig.slug}' has no validated model for this user.`,
        );
      }

      const mainModel = resolveModel(model, config);

      const message = await generateMessage({
        result,
        originalMessages: uiMessages,
        tools,
        model: mainModel,
        compaction,
      });

      await persistAssistantMessage({
        req,
        chatId: context.chatId,
        message: { ...message, parts: repairInterruptedParts(message.parts) },
        history: uiMessages,
        mainModel,
      });

      outcome = 'completed';

      return result;
    } finally {
      lease.stop();

      await releaseIdleTurn({ req, claim, lease, outcome: lease.stopped() ? 'stopped' : outcome });
    }
  };

  const stream = async <O extends AIOutput = never>({
    output,
    model,
    reasoning,
    ...opts
  }: AgentStreamOpts<O>): Promise<AgentStreamResult<O>> => {
    const selection = runSelection({ model, reasoning });

    return runStream(await buildCall(selection ? { ...opts, selection } : opts), output);
  };

  const streamMessage = (async (
    opts: AgentStreamMessageOpts,
  ): Promise<
    | AgentStreamMessageResult
    | AgentStreamMessageQueuedResult
    | AgentStreamMessageStartedResult
    | AgentStreamMessageRunningResult
  > => {
    const { chatId, channelAccess, clientTools, delivery, wait, ...runOpts } = opts;
    const req = await frogbot.createRequest(runOpts.req);
    const overrideAccess = runOpts.overrideAccess === true;

    if (!overrideAccess && !isAgentAccessChecked(opts)) {
      await assertAgentAccess({ req, agent: instance });
    }

    runOpts.abortSignal?.throwIfAborted();

    const incoming = await toPersistentMessages(runOpts, tools);

    const context = await resolveChatContext({
      req,
      agentSlug: agentConfig.slug,
      chatId,
      incoming,
      tools,
      channelAccess,
      delivery,
      via: 'code',
    });

    if (context.status === 'queued') return context;

    const started = { chatId: context.chatId, turnId: context.claim.attempt };

    const host = () =>
      hostTurn({
        req,
        agent: instance,
        claim: context.claim,
        uiMessages: context.uiMessages,
        selection: context.selection,
        clientTools,
        overrideAccess,
        autoApprove: runOpts.autoApprove,
        abortSignal: runOpts.abortSignal,
        ...(wait === false
          ? { detached: true }
          : {
              onError: (error: unknown) => {
                throw error;
              },
            }),
      });

    if (wait === false && (await req.transactionID) != null) {
      void startAfterCommit({ req, chatId: context.chatId, host });

      return { status: 'started', ...started };
    }

    const turn = await host().catch((error: unknown) => {
      if (isRunningElsewhere(error)) return undefined;

      throw error;
    });

    if (wait === false) return { status: 'started', ...started };

    if (!turn) return { status: 'running', ...started };

    return Object.assign(turn.result, {
      chatId: context.chatId,
      uiMessageStream: turn.uiMessageStream,
      persistence: turn.persistence,
    });
  }) as AgentStreamMessage;

  instance = {
    slug: agentConfig.slug,
    config: agentConfig,
    aiAgent,
    generate,
    stream,
    streamMessage,
  };

  bindMCPConnections(instance, deps.mcp);

  return instance;
}

async function startAfterCommit({
  req,
  chatId,
  host,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  host: () => Promise<unknown>;
}): Promise<void> {
  try {
    if (!(await transactionEnded(req))) return;

    delete req.transactionID;

    await host();
  } catch (error) {
    if (isRunningElsewhere(error)) return;

    req.frogbot.logger.error(
      { err: error, chatId },
      '[frogbot] A turn started inside a transaction failed after it committed.',
    );
  }
}

async function generateResultOf({ result }: TurnStream): Promise<AgentGenerateResult> {
  const [content, text, reasoning, reasoningText, files, sources, toolCalls] = await Promise.all([
    result.content,
    result.text,
    result.reasoning,
    result.reasoningText,
    result.files,
    result.sources,
    result.toolCalls,
  ]);

  const [staticToolCalls, dynamicToolCalls, toolResults, staticToolResults, dynamicToolResults] =
    await Promise.all([
      result.staticToolCalls,
      result.dynamicToolCalls,
      result.toolResults,
      result.staticToolResults,
      result.dynamicToolResults,
    ]);

  const [finishReason, rawFinishReason, stoppedBy, usage, totalUsage, warnings] = await Promise.all(
    [
      result.finishReason,
      result.rawFinishReason,
      result.stoppedBy,
      result.usage,
      result.totalUsage,
      result.warnings,
    ],
  );

  const [request, response, responseMessages, providerMetadata, steps, finalStep, output] =
    await Promise.all([
      result.request,
      result.response,
      result.responseMessages,
      result.providerMetadata,
      result.steps,
      result.finalStep,
      result.output,
    ]);

  return {
    content,
    text,
    reasoning,
    reasoningText,
    files,
    sources,
    toolCalls,
    staticToolCalls,
    dynamicToolCalls,
    toolResults,
    staticToolResults,
    dynamicToolResults,
    finishReason,
    rawFinishReason,
    ...(stoppedBy === undefined ? {} : { stoppedBy }),
    usage,
    totalUsage,
    warnings,
    request,
    response,
    responseMessages,
    providerMetadata,
    steps,
    finalStep,
    output,
  };
}

function runSelection({ model, reasoning }: AgentSelection): AgentSelection | undefined {
  if (model === undefined && reasoning === undefined) return undefined;

  return {
    ...(model === undefined ? {} : { model }),
    ...(reasoning === undefined ? {} : { reasoning }),
  };
}

async function persistCompactionParts({
  req,
  chatId,
  uiMessages,
  compaction,
}: {
  req: FrogBotRequest;
  chatId: number | string;
  uiMessages: UIMessage[];
  compaction: CompactionParts;
}): Promise<void> {
  const parts = compaction.parts();

  if (parts.length === 0) return;

  const last = uiMessages.at(-1);
  const message: UIMessage =
    last?.role === 'assistant'
      ? { ...last, parts: [...last.parts, ...parts] }
      : { id: generateId(), role: 'assistant', parts };

  await persistAssistantMessage({ req, chatId, message });
}

async function canAsk({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: number | string | undefined;
}): Promise<boolean> {
  if (chatId === undefined) return false;

  const { depth } = await consultChain({ req, chatId });

  return depth < askDepthLimit(req);
}

async function readAutoApprove({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: number | string;
}): Promise<boolean> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as { autoApprove?: boolean | null } | null;

  return chat?.autoApprove === true;
}

async function toPersistentMessages(
  opts: AgentStreamOpts,
  tools: ReturnType<typeof toAISDKTools>,
): Promise<UIMessage[]> {
  if ('prompt' in opts && opts.prompt !== undefined) {
    return [
      {
        id: generateId(),
        role: 'user',
        parts: [{ type: 'text', text: opts.prompt }],
      },
    ];
  }

  const messages = opts.messages ?? [];
  if (messages.some((message) => !('parts' in message))) {
    throw frogbotError('request.invalid', 'Chat persistence requires UI messages');
  }

  return validateChatMessages(messages, tools);
}
