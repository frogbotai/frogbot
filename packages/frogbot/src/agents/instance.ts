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
import type { AIChatMode, AIOutput, SanitizedAIConfig } from '../ai/types.js';
import { resolveChatContext } from '../chat/chatContext.js';
import { compactionEpoch, toCompactedModelMessages } from '../chat/compaction/history.js';
import type { CompactionRun } from '../chat/compaction/run.js';
import { compactionStep, createCompactionRun, overflowRetry } from '../chat/compaction/run.js';
import type { CompactionParts } from '../chat/compaction/stream.js';
import { createCompactionParts } from '../chat/compaction/stream.js';
import { generateMessage } from '../chat/generateMessage.js';
import { persistAssistantMessage } from '../chat/messagePersistence.js';
import { actorFromRequest } from '../chat/turn/actor.js';
import { messagesConfig, repairInterruptedParts } from '../chat/turn/messages.js';
import { promoteQueuedMessage, promoteSteerMessages } from '../chat/turn/queue.js';
import { assertChatMode, assertStoredSelection } from '../chat/turn/selection.js';
import { holdTurn, releaseTurn } from '../chat/turn/state.js';
import { streamTurn } from '../chat/turn/streamTurn.js';
import { validateChatMessages } from '../chat/validateMessages.js';
import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import type { FrogBot, Logger } from '../frogbot.js';
import type { MCPConnections } from '../mcp/connections.js';
import { resolveMCPTools } from '../mcp/tools.js';
import type { CompactionInput } from '../memory/agent.js';
import { startAfterTurn, startBeforeCompaction } from '../memory/agent.js';
import { lastUserIndex, recallHits, recallMemories, withRecalled } from '../memory/prompt.js';
import { markMemoryAgentRun, memoryRun } from '../memory/run-context.js';
import { canUseTool, NO_TOOL_ACCESS } from '../tools/access.js';
import type { ToolApprovalOption, ToolGrant } from '../tools/approval.js';
import {
  hasToolGrant,
  resolveToolApproval,
  toApprovalStatus,
  toolGrant,
} from '../tools/approval.js';
import type { ToolCtx } from '../tools/types.js';
import { isClientTool } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { reasoningAuthor, stepReasoning } from '../uploads/foreignReasoning.js';
import { toAgentModelMessages } from '../uploads/toAgentModelMessages.js';
import type { AttachmentHashes } from '../uploads/toModelInput.js';
import { toModelInput } from '../uploads/toModelInput.js';
import { askDepthLimit, consultChain } from './askAgent/chain.js';
import { usableAskTargets } from './askAgent/targets.js';
import { ASK_AGENT_SLUG, askAgentTool } from './askAgent/tool.js';
import type { BuildSections } from './context/chat.js';
import { rebuildBaseline, startChatContext } from './context/chat.js';
import { noticeRule, promptSections, renderSections } from './context/sections.js';
import type { ChatBaseline, TurnContextFilter } from './context/store.js';
import { isTurnContext, resolveTurnContexts, scopeKey, turnContextsOf } from './context/store.js';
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
import type { ResolvedAgentSelection } from './service.js';
import {
  assertAgentAccess,
  isAgentAccessChecked,
  userDefaultModel,
  withAgentAccessChecked,
} from './service.js';
import {
  chatToolRefiners,
  decideToolCall,
  hookBase,
  resubmittedMode,
  type ToolCallVerdict,
  toolRefiners,
  withToolHooks,
} from './toolHooks.js';
import { toAISDKTools, toAISDKToolsContext } from './tools.js';
import type {
  AgentCallOptions,
  AgentGenerateOpts,
  AgentGenerateResult,
  AgentInstance,
  AgentSelection,
  AgentStreamMessageOpts,
  AgentStreamMessageQueuedResult,
  AgentStreamMessageResult,
  AgentStreamOpts,
  AgentStreamResult,
  SanitizedAgentConfig,
} from './types.js';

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
  mcpTools: ToolSet;
  mcpApprovals: ReadonlyMap<string, ToolApprovalOption>;
  askTool?: ToolSet[string];
  autoApprove: boolean;
  grants: readonly ToolGrant[];
  stepped?: boolean;
  denied: ReadonlySet<string>;
  compaction?: CompactionRun;
  recalled?: Promise<ModelMessage | undefined>;
  instructions?: string;
  instructionsTail?: string[];
  baseline?: ChatBaseline;
  turnContext?: ModelMessage;
  cacheTtl: CacheTtl;
};

export function createAgentInstance(
  agentConfig: SanitizedAgentConfig,
  deps: AgentInstanceDeps,
): AgentInstance {
  const { gateway, config, frogbot } = deps;
  const clientTools = (agentConfig.tools ?? []).filter(isClientTool);
  const clientToolSlugs = new Set(clientTools.map(({ slug }) => slug));
  const clientSteps = new WeakSet<ModelMessage[]>();
  const hooks = agentConfig.hooks;
  const tools = toAISDKTools(agentConfig.tools, {
    skip: (messages) => clientSteps.has(messages),
    hooks,
    logger: frogbot.logger,
  });

  const serverToolSlugs = (agentConfig.tools ?? [])
    .filter((tool) => !isClientTool(tool))
    .map(({ slug }) => slug);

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
  const decides = !!hooks?.beforeToolCall?.length;

  const guardedTools = (agentConfig.tools ?? []).filter(
    (tool) => !isClientTool(tool) && tool.access !== undefined,
  );

  const deniedTools = async ({
    req,
    agent,
    chat,
    mode,
  }: { req: FrogBotRequest; agent: ToolCtx['agent'] } & Pick<ToolCtx, 'chat' | 'mode'>) => {
    const allowed = await Promise.all(
      guardedTools.map((tool) =>
        canUseTool({ tool, req, agent, chat, mode, logger: frogbot.logger }),
      ),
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
      hooks,
      logger: frogbot.logger,
    })[ASK_AGENT_SLUG];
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
      const agent = { slug: agentConfig.slug, runId: options.runId!, chatId: options.chatId };
      const ctx: ToolCtx = {
        req: options.req!,
        agent: agentConfig.memory ? markMemoryAgentRun(agent) : agent,
        overrideAccess: options.overrideAccess === true,
        ...(options.chatId === undefined ? {} : { chat: { id: options.chatId } }),
        ...(options.selection?.mode === undefined ? {} : { mode: options.selection.mode }),
      };

      const base = hookBase(ctx);

      const kinds = new Set(options.clientTools?.kinds ?? []);
      const req = options.req!;
      const chatId = options.chatId;
      const run = runs.get(options)!;

      const mcpToolNames = Object.keys(run.mcpTools);
      const refinedTools = [...serverToolSlugs, ...mcpToolNames];
      const refineToolInput = resumableRefiners({
        refiners: toolRefiners({ hooks, base, tools: refinedTools, logger: frogbot.logger }),
        resumed:
          options.resumed &&
          toolRefiners({
            hooks,
            base: { ...omitMode(base), ...options.resumed },
            tools: refinedTools,
            logger: frogbot.logger,
          }),
        stepped: () => run.stepped,
      });

      const memory = agentConfig.memory ? { req, agent: ctx.agent } : undefined;
      const build: BuildSections = (section) =>
        promptSections({
          config: agentConfig,
          req,
          ...(memory
            ? { memory: { source: memory, ...(section === undefined ? {} : { section }) } }
            : {}),
        });

      const history = chatId === undefined ? undefined : options.compaction?.history;
      const scopes = memory ? await (await memoryRun(memory)).resolved() : [];
      const readable = scopeKey(scopes);
      const contexts = turnContextsOf(call.messages ?? []);
      let filter: TurnContextFilter = { readable: new Set(readable) };

      const refresh = async (id: DocID, compaction?: string) => {
        run.baseline = await rebuildBaseline({
          req,
          chatId: id,
          compaction,
          scopes: readable,
          build,
        });

        run.instructions = renderSections(run.baseline.sections);
        run.instructionsTail = [noticeRule(run.baseline.id)];
        run.turnContext = undefined;

        return [run.instructions, ...run.instructionsTail];
      };

      if (chatId !== undefined && history) {
        const chat = await startChatContext({
          req,
          agent: agentConfig.slug,
          chatId,
          history,
          contexts,
          scopes,
          build,
          ...(memory ? { recall: (query, exclude) => recallHits(memory, query, exclude) } : {}),
          ...(options.hookContext ? { hooks: options.hookContext } : {}),
        });

        run.baseline = chat.baseline;
        run.turnContext = chat.turn;
        run.instructions = renderSections(chat.baseline.sections);
        run.instructionsTail = [noticeRule(chat.baseline.id)];
        filter = { baseline: chat.baseline.id, readable: chat.readable, stale: chat.stale };

        if (run.compaction) {
          const compaction = run.compaction;

          compaction.contexts = new Map(chat.saved ? [...contexts, chat.saved] : contexts);
          compaction.replay = { readable: chat.readable, stale: chat.stale };
          compaction.rebuild = () => refresh(chatId, compactionEpoch(compaction.history));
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
        ...(mcpToolNames.length === 0 && !run.askTool
          ? {}
          : {
              tools: {
                ...tools,
                ...withToolHooks({ tools: run.mcpTools, hooks, ctx, logger: frogbot.logger }),
                ...(run.askTool ? { [ASK_AGENT_SLUG]: run.askTool } : {}),
              },
            }),
        toolsContext: toAISDKToolsContext(agentConfig.tools, ctx),
        ...(refineToolInput ? { experimental_refineToolInput: refineToolInput } : {}),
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

          const hooked = decides && !clientToolSlugs.has(toolCall.toolName);

          if (approval === undefined && !hooked) return { type: 'not-applicable' };

          const verdict =
            hooked && hooks
              ? await decideToolCall({
                  hooks,
                  base,
                  tool: toolCall.toolName,
                  input: toolCall.input,
                  logger: frogbot.logger,
                })
              : undefined;

          const resolved =
            verdict?.decision === 'deny'
              ? { mode: false as const }
              : await resolveToolApproval({
                  approval,
                  input: toolCall.input,
                  req,
                  agent: ctx.agent,
                  tool: { slug: toolCall.toolName },
                  chat: ctx.chat,
                  mode: ctx.mode,
                  logger: frogbot.logger,
                });

          const grant = toolGrant({ tool: toolCall.toolName, verdict });
          const status = toApprovalStatus({
            ...resolved,
            ...(verdict ? { verdict } : {}),
            autoApprove: run.autoApprove,
            granted: hasToolGrant(run.grants, grant),
            canAsk: options.clientTools?.approval === true,
          });

          const switchMode = offeredSwitchMode({
            verdict,
            modes: config.chat?.modes,
            tool: toolCall.toolName,
            logger: frogbot.logger,
          });

          if (status.type === 'user-approval') {
            options.approvalOffers?.set(
              toolCall.toolCallId,
              switchMode !== undefined
                ? { switchMode }
                : resolved.mode === 'required'
                  ? {}
                  : { grant },
            );
          }

          return status;
        },
        prepareStep: async ({ messages, stepNumber, steps = [], initialMessages = messages }) => {
          run.stepped = true;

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
          const reasoning =
            variant?.providerOptions ?? resolveModelDefaultReasoning({ config, model });

          const providerOptions = {
            ...reasoning,
            openai: {
              ...reasoning?.openai,
              promptCacheKey: chatId === undefined ? `agent:${agentConfig.slug}` : `chat:${chatId}`,
            },
          };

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
                });

          const { inputs, provider } = resolveModelInputs({ config, model });
          const shape = (stepMessages: ModelMessage[]) =>
            toModelInput({
              messages: stepReasoning({
                messages: stepMessages,
                promptModel: run.promptModel,
                model,
                resolve: (name) => resolveModel(name, config),
              }),
              inputs,
              provider,
              hashes: run.hashes,
            });

          if (memory && stepNumber === 0 && !run.baseline) {
            run.recalled = recallMemories(memory, messages);
          }

          const compacted = run.compaction
            ? await compactionStep({
                run: run.compaction,
                messages,
                initialMessages,
                steps,
                stepNumber,
                model,
                steered: steeredMessages,
                shape,
              })
            : steeredMessages.length === 0
              ? messages
              : [...messages, ...steeredMessages];

          const compaction = run.compaction ? compactionEpoch(run.compaction.history) : undefined;
          if (
            chatId !== undefined &&
            run.baseline !== undefined &&
            compaction !== run.baseline.compaction
          ) {
            await refresh(chatId, compaction);
          }

          const stepMessages = withRecalled(
            compacted,
            run.turnContext ?? (await run.recalled),
            lastUserIndex(compacted.slice(0, compacted.length - steeredMessages.length)),
          );

          const middleware = [
            reasoningAuthor(model),
            ...(run.compaction && config.compaction.auto ? [overflowRetry(run.compaction)] : []),
          ];

          const shaped = shape(stepMessages);
          const ttl = cacheTtl(shaped, run.cacheTtl);
          const fit = coreBreakpoints(shaped);

          return {
            model: wrapLanguageModel({ model: run.op.chatModel(model), middleware }),
            providerOptions,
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
      overrideAccess
        ? new Set<string>()
        : deniedTools({
            req,
            agent,
            ...(options.chatId === undefined ? {} : { chat: { id: options.chatId } }),
            ...(options.selection?.mode === undefined ? {} : { mode: options.selection.mode }),
          }),
    ]);

    const askTool = toolSlugs.has(ASK_AGENT_SLUG)
      ? await runAskTool({ req, chatId: options.chatId, overrideAccess })
      : undefined;

    if (toolSlugs.has(ASK_AGENT_SLUG) && !askTool) denied.add(ASK_AGENT_SLUG);

    const op = gateway.operation({
      operation: 'chat.completions',
      model: selection.model,
      context: {
        req,
        agent,
        trackUsage: false,
      },
    });

    const chatApprovals =
      (asks || decides) && options.chatId !== undefined
        ? await readChatApprovals({ req, chatId: options.chatId })
        : undefined;

    const autoApprove = options.autoApprove ?? chatApprovals?.autoApprove ?? false;

    const cacheTtl = runCacheTtl(agentConfig.promptCache?.ttl, options.humanPaced === true);
    const run: AgentRun = {
      op,
      selection,
      promptModel: selection.model,
      models: [],
      hashes: new Map(),
      mcpTools: mcp.tools,
      mcpApprovals: mcp.approvals,
      ...(askTool ? { askTool } : {}),
      autoApprove,
      grants: chatApprovals?.grants ?? [],
      denied,
      cacheTtl,
      ...(options.chatId !== undefined && options.compaction
        ? {
            compaction: createCompactionRun({
              req,
              chatId: options.chatId,
              config,
              tools,
              options: options.compaction,
              abortSignal: call.abortSignal,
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
    const { chatId, output, model: runModel, reasoning, mode, ...runOpts } = opts;
    const req = await frogbot.createRequest(runOpts.req);
    const overrideAccess = runOpts.overrideAccess === true;

    if (!overrideAccess) await assertAgentAccess({ req, agent: instance });

    assertChatMode({ config, mode });

    const requested = runSelection({ model: runModel, reasoning });

    if (requested) {
      await assertStoredSelection({ agent: instance, config, selection: requested, req });
    }

    const incoming = await toPersistentMessages(
      runOpts,
      tools,
      chatToolRefiners({
        req,
        agent: agentConfig.slug,
        chatId,
        tools,
        mode: resubmittedMode('messages' in runOpts ? runOpts.messages : undefined),
      }),
    );

    const context = await resolveChatContext({
      req,
      agentSlug: agentConfig.slug,
      chatId,
      incoming,
      ...(mode === undefined ? {} : { selection: { mode } }),
      tools,
      queue: false,
      via: 'code',
    });

    if (context.status !== 'ready') {
      throw new Error(`[frogbot] Chat '${context.chatId}' could not start a turn.`);
    }

    const { claim, uiMessages } = context;
    const { mode: storedMode, ...stored } = context.selection;
    const runMode = mode ?? storedMode;
    const selection: AgentSelection = {
      ...(requested ?? stored),
      ...(runMode === undefined ? {} : { mode: runMode }),
    };

    const lease = holdTurn({ req, claim });
    const compaction = createCompactionParts();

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

      return result;
    } finally {
      lease.stop();

      if (await releaseTurn({ req, claim, state: 'idle' })) {
        await promoteQueuedMessage({ req, chatId: context.chatId });
      }
    }
  };

  const stream = async <O extends AIOutput = never>({
    output,
    model,
    reasoning,
    mode,
    ...opts
  }: AgentStreamOpts<O>): Promise<AgentStreamResult<O>> => {
    assertChatMode({ config, mode });

    const selection = runSelection({ model, reasoning, mode });

    return runStream(await buildCall(selection ? { ...opts, selection } : opts), output);
  };

  const streamMessage = async (
    opts: AgentStreamMessageOpts,
  ): Promise<AgentStreamMessageResult | AgentStreamMessageQueuedResult> => {
    const { chatId, channelAccess, clientTools, delivery, ...runOpts } = opts;
    const req = await frogbot.createRequest(runOpts.req);
    const overrideAccess = runOpts.overrideAccess === true;

    if (!overrideAccess && !isAgentAccessChecked(opts)) {
      await assertAgentAccess({ req, agent: instance });
    }

    runOpts.abortSignal?.throwIfAborted();

    const incoming = await toPersistentMessages(
      runOpts,
      tools,
      chatToolRefiners({
        req,
        agent: agentConfig.slug,
        chatId,
        tools,
        mode: resubmittedMode('messages' in runOpts ? runOpts.messages : undefined),
      }),
    );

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

    const turn = await streamTurn({
      req,
      agent: instance,
      claim: context.claim,
      uiMessages: context.uiMessages,
      selection: context.selection,
      clientTools,
      overrideAccess,
      autoApprove: runOpts.autoApprove,
      abortSignal: runOpts.abortSignal,
      onError: (error) => {
        throw error;
      },
    });

    return Object.assign(turn.result, {
      chatId: context.chatId,
      uiMessageStream: turn.uiMessageStream,
      persistence: turn.persistence,
    });
  };

  instance = {
    slug: agentConfig.slug,
    config: agentConfig,
    aiAgent,
    generate,
    stream,
    streamMessage,
  };

  return instance;
}

function runSelection({ model, reasoning, mode }: AgentSelection): AgentSelection | undefined {
  if (model === undefined && reasoning === undefined && mode === undefined) return undefined;

  return {
    ...(model === undefined ? {} : { model }),
    ...(reasoning === undefined ? {} : { reasoning }),
    ...(mode === undefined ? {} : { mode }),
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

type Refiners = ReturnType<typeof toolRefiners>;

function resumableRefiners({
  refiners,
  resumed,
  stepped,
}: {
  refiners: Refiners;
  resumed: Refiners;
  stepped: () => boolean | undefined;
}): Refiners {
  if (!refiners || !resumed) return refiners;

  return Object.fromEntries(
    Object.entries(refiners).map(([tool, refine]) => [
      tool,
      (input: unknown) => (stepped() ? refine : resumed[tool])(input),
    ]),
  );
}

function omitMode<T extends { mode?: string }>({ mode: _mode, ...rest }: T): Omit<T, 'mode'> {
  return rest;
}

async function readChatApprovals({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: number | string;
}): Promise<{ autoApprove: boolean; grants: readonly ToolGrant[] }> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as { autoApprove?: boolean | null; toolGrants?: ToolGrant[] | null } | null;

  return { autoApprove: chat?.autoApprove === true, grants: chat?.toolGrants ?? [] };
}

async function toPersistentMessages(
  opts: AgentStreamOpts,
  tools: ReturnType<typeof toAISDKTools>,
  refineToolInput: ReturnType<typeof chatToolRefiners>,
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

  return validateChatMessages(messages, tools, refineToolInput);
}

function offeredSwitchMode({
  verdict,
  modes,
  tool,
  logger,
}: {
  verdict: ToolCallVerdict | undefined;
  modes: readonly AIChatMode[] | undefined;
  tool: string;
  logger: Pick<Logger, 'error'>;
}): string | undefined {
  const switchMode = verdict?.decision === 'ask' ? verdict.switchMode : undefined;

  if (switchMode === undefined || !modes || modes.some(({ value }) => value === switchMode)) {
    return switchMode;
  }

  logger.error(
    { tool, switchMode },
    `[frogbot] A beforeToolCall hook offered switchMode '${switchMode}' on '${tool}', which isn't in ai.chat.modes; the offer is dropped.`,
  );

  return undefined;
}
