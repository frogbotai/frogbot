import { defaultAccessFn, type SanitizedAIBase } from '../../ai/config/sanitize.js';
import { getConfiguredChatModelIds, getConfiguredModelIds } from '../../ai/models.js';
import { withArtifactTools } from '../../artifacts/sanitize.js';
import { withChatSearchTools } from '../../chat/search/agent.js';
import type { ValidationMode } from '../../config/validationContext.js';
import { sanitizeMCPServers } from '../../mcp/server.js';
import type { MCPServer } from '../../mcp/types.js';
import { withMemoryTools } from '../../memory/agent.js';
import type { MemoryAdapter } from '../../memory/types.js';
import { isPieceInstance, pieceInstanceRuntime } from '../../pieces/definePiece.js';
import { pieceCapabilities, type PieceInstance } from '../../pieces/types.js';
import { sanitizeSkills } from '../../skills/config/sanitize.js';
import { buildSkillTools } from '../../skills/tools.js';
import { sanitizeToolList } from '../../tools/config/sanitize.js';
import type { AnyTool } from '../../tools/types.js';
import { isRecord } from '../../utilities/isRecord.js';
import { isURLSafeSlug } from '../../utilities/isURLSafeSlug.js';
import { checkAgentEnvironments } from '../../vm/sanitize.js';
import type { VMAdapter } from '../../vm/types.js';
import { toAskTarget } from '../askAgent/targets.js';
import { ASK_AGENT_SLUG, askAgentTool } from '../askAgent/tool.js';
import { assertAgentCallSettings } from '../callSettings.js';
import { repoContextOn } from '../repo/option.js';
import { withRepoSkills } from '../repo/skills.js';
import { resolveScheduleCron } from '../resolveScheduleTasks.js';
import { resolveCoordinator, withThreadTools } from '../threads/config.js';
import type { AgentConfig, AgentModelId, SanitizedAgentConfig } from '../types.js';

const CHAT_DETAILS: readonly unknown[] = ['verbose', 'normal', 'focus'];

type SanitizeAgentsArgs = {
  agents?: AgentConfig[];
  ai: SanitizedAIBase | undefined;
  memory?: MemoryAdapter;
  mode: ValidationMode;
  rootTools: AnyTool[];
  rootMCP: MCPServer[];
  vm?: VMAdapter;
};

const AGENT_MODES = new Set(['primary', 'subagent', 'all']);

export function sanitizeAgents(args: SanitizeAgentsArgs): SanitizedAgentConfig[] | undefined {
  const agents = withThreadTools(withAskTools(sanitizeAgentList(args)));

  checkAgentEnvironments(agents ?? [], args.vm);

  const defaultAgent = args.ai?.chat?.defaultAgent;

  if (defaultAgent === undefined) return agents;

  const agent = agents?.find(({ slug }) => slug === defaultAgent);

  if (!agent) {
    throw new Error(
      `[frogbot] \`ai.chat.defaultAgent\` '${defaultAgent}' is not a configured agent. Configured agents: ${agents?.map(({ slug }) => slug).join(', ') || 'none'}.`,
    );
  }

  if (agent.mode === 'subagent' || agent.hidden) {
    throw new Error(
      `[frogbot] \`ai.chat.defaultAgent\` '${defaultAgent}' is ${agent.hidden ? 'hidden' : "mode 'subagent'"}, so New chat can't open it.`,
    );
  }

  return agents;
}

function withAskTools(
  agents: SanitizedAgentConfig[] | undefined,
): SanitizedAgentConfig[] | undefined {
  const bySlug = new Map(agents?.map((agent) => [agent.slug, agent]));

  return agents?.map((agent) => {
    const { asks } = agent;

    if (asks === undefined) return agent;

    if (!Array.isArray(asks)) {
      throw new Error(`[frogbot] Agent '${agent.slug}' asks must be an array of agent slugs.`);
    }

    for (const [index, slug] of asks.entries()) {
      const target = typeof slug === 'string' ? bySlug.get(slug) : undefined;
      const problem = !target
        ? 'is not a configured agent'
        : slug === agent.slug
          ? 'is the agent itself'
          : asks.indexOf(slug) !== index
            ? 'is listed twice'
            : target.mode === 'primary'
              ? "is mode 'primary', so other agents can't ask it"
              : undefined;

      if (problem) {
        throw new Error(
          `[frogbot] Agent '${agent.slug}' asks '${String(slug)}', which ${problem}.`,
        );
      }
    }

    const [first, ...rest] = asks.map((slug) =>
      toAskTarget({ slug, profile: bySlug.get(slug)!.profile }),
    );

    if (!first) return agent;

    if (agent.tools?.some((tool) => tool.slug === ASK_AGENT_SLUG)) {
      throw new Error(`[frogbot] Tool slug '${ASK_AGENT_SLUG}' is reserved for agent \`asks\`.`);
    }

    return {
      ...agent,
      tools: [...(agent.tools ?? []), askAgentTool({ targets: [first, ...rest] })],
    };
  });
}

function sanitizeAgentList({
  agents,
  ai,
  memory,
  mode,
  rootTools,
  rootMCP,
}: SanitizeAgentsArgs): SanitizedAgentConfig[] | undefined {
  if (agents === undefined) return undefined;

  if (!Array.isArray(agents)) {
    throw new Error('[frogbot] `agents` must be an array.');
  }

  if (agents.length === 0) {
    return undefined;
  }

  if (!ai) {
    throw new Error('[frogbot] `agents` requires an `ai` configuration block.');
  }

  const configuredModels = new Set(getConfiguredModelIds(ai));
  const chatModels = new Set(getConfiguredChatModelIds(ai));
  const slugs = new Set<string>();
  const channelOwners = new Map<PieceInstance, string>();

  return agents.map<SanitizedAgentConfig>((agent) => {
    if (!isRecord(agent) || typeof agent.slug !== 'string' || !agent.slug.trim()) {
      throw new Error('[frogbot] Every agent must have a `slug`.');
    }

    if (!isURLSafeSlug(agent.slug)) {
      throw new Error(`[frogbot] Agent slug '${agent.slug}' is not URL-safe.`);
    }

    if (slugs.has(agent.slug)) {
      throw new Error(`[frogbot] Duplicate agent slug: '${agent.slug}'.`);
    }

    slugs.add(agent.slug);

    const modelConfig =
      typeof agent.model === 'object' && agent.model !== null ? agent.model : undefined;

    const modelId =
      typeof agent.model === 'string' ? agent.model : (modelConfig?.default ?? ai.defaultModel);

    const allowModels = (agent as AgentConfig & { allowModels?: unknown }).allowModels;

    if (allowModels !== undefined) {
      const options = Array.isArray(allowModels)
        ? `[${allowModels.map((model) => `'${model}'`).join(', ')}]`
        : '[...]';

      throw new Error(
        `[frogbot] Agent '${agent.slug}' uses \`allowModels\`, which was removed. Use \`model: { default: '${modelId ?? '<default>'}', options: ${options} }\`.`,
      );
    }

    if (typeof modelId !== 'string' || !modelId.trim()) {
      throw new Error(
        `[frogbot] Agent '${agent.slug}' requires a \`model\` or \`ai.defaultModel\`.`,
      );
    }

    const options = modelConfig?.options;

    if (modelConfig && options !== '*' && !Array.isArray(options)) {
      throw new Error(`[frogbot] Agent '${agent.slug}' model.options must be \`'*'\` or an array.`);
    }

    const modelOptions = options === '*' ? [...chatModels] : (options ?? []);

    if (
      typeof agent.instructions !== 'function' &&
      (typeof agent.instructions !== 'string' || !agent.instructions.trim())
    ) {
      throw new Error(`[frogbot] Agent '${agent.slug}' requires \`instructions\`.`);
    }

    if (agent.profile !== undefined) {
      if (!isRecord(agent.profile)) {
        throw new Error(`[frogbot] Agent '${agent.slug}' profile must be an object.`);
      }

      for (const field of ['name', 'avatar', 'description'] as const) {
        const value = agent.profile[field];
        if (value !== undefined && (typeof value !== 'string' || !value.trim())) {
          throw new Error(
            `[frogbot] Agent '${agent.slug}' profile ${field} must be a non-empty string.`,
          );
        }
      }

      const { starters } = agent.profile;

      if (
        starters !== undefined &&
        (!Array.isArray(starters) ||
          starters.some((starter) => typeof starter !== 'string' || !starter.trim()) ||
          new Set(starters).size !== starters.length)
      ) {
        throw new Error(
          `[frogbot] Agent '${agent.slug}' profile starters must be an array of distinct, non-empty strings.`,
        );
      }
    }

    if (
      agent.admin !== undefined &&
      (!isRecord(agent.admin) ||
        (agent.admin.page !== undefined && typeof agent.admin.page !== 'boolean'))
    ) {
      throw new Error(`[frogbot] Agent '${agent.slug}' admin.page must be a boolean.`);
    }

    if (agent.mode !== undefined && !AGENT_MODES.has(agent.mode)) {
      throw new Error(
        `[frogbot] Agent '${agent.slug}' mode must be 'primary', 'subagent' or 'all'.`,
      );
    }

    if (agent.hidden !== undefined && typeof agent.hidden !== 'boolean') {
      throw new Error(`[frogbot] Agent '${agent.slug}' hidden must be a boolean.`);
    }

    if (
      agent.chat !== undefined &&
      (!isRecord(agent.chat) ||
        (agent.chat.detail !== undefined && !CHAT_DETAILS.includes(agent.chat.detail)))
    ) {
      throw new Error(
        `[frogbot] Agent '${agent.slug}' chat.detail must be 'verbose', 'normal' or 'focus'.`,
      );
    }

    for (const option of ['idleTimeoutMs', 'toolIdleTimeoutMs', 'maxDurationMs'] as const) {
      const value: unknown = agent.turn?.[option];

      if (value !== undefined && value !== false && !(typeof value === 'number' && value > 0)) {
        throw new Error(
          `[frogbot] Agent '${agent.slug}' turn.${option} must be a positive number of milliseconds or false.`,
        );
      }
    }

    if (agent.turn?.job !== undefined && typeof agent.turn.job !== 'boolean') {
      throw new Error(`[frogbot] Agent '${agent.slug}' turn.job must be a boolean.`);
    }

    if (
      agent.environment !== undefined &&
      typeof agent.environment !== 'function' &&
      (typeof agent.environment !== 'string' || !agent.environment)
    ) {
      throw new Error(`[frogbot] Agent '${agent.slug}' environment must be a name or a function.`);
    }

    if (agent.access !== undefined && typeof agent.access !== 'function') {
      throw new Error(`[frogbot] Agent '${agent.slug}' access must be a function.`);
    }

    if (agent.channels !== undefined) {
      if (!Array.isArray(agent.channels)) {
        throw new Error(
          `[frogbot] Agent '${agent.slug}' channels must be an array when configured.`,
        );
      }

      for (const instance of agent.channels) {
        if (!isPieceInstance(instance) || !instance[pieceCapabilities].channel) {
          throw new Error(
            `[frogbot] Every channel in agent '${agent.slug}' must be a channel-capable piece instance.`,
          );
        }

        if (pieceInstanceRuntime(instance).auth === undefined) {
          throw new Error(
            `[frogbot] Channel '${instance.slug}' in agent '${agent.slug}' requires factory auth.`,
          );
        }

        const owner = channelOwners.get(instance);

        if (owner) {
          throw new Error(
            `[frogbot] Channel '${instance.slug}' is mounted by agents '${owner}' and '${agent.slug}'. Create a separate instance for each agent.`,
          );
        }

        channelOwners.set(instance, agent.slug);
      }
    }

    if (
      agent.stopWhen !== undefined &&
      typeof agent.stopWhen !== 'function' &&
      (!Array.isArray(agent.stopWhen) ||
        agent.stopWhen.length === 0 ||
        agent.stopWhen.some((condition) => typeof condition !== 'function'))
    ) {
      throw new Error(
        `[frogbot] Agent '${agent.slug}' stopWhen must contain at least one condition.`,
      );
    }

    assertAgentCallSettings(agent);

    const ttl = agent.promptCache?.ttl;

    if (ttl !== undefined && ttl !== 'auto' && ttl !== '5m' && ttl !== '1h') {
      throw new Error(
        `[frogbot] Agent '${agent.slug}' promptCache.ttl must be 'auto', '5m' or '1h'.`,
      );
    }

    for (const [field, candidate] of [
      [modelConfig ? 'model.default' : 'model', modelId],
      ...(options !== '*' ? modelOptions.map((model) => ['model.options', model]) : []),
    ] as Array<[string, unknown]>) {
      if (typeof candidate !== 'string' || !candidate.trim()) {
        throw new Error(`[frogbot] Agent '${agent.slug}' ${field} must contain model IDs.`);
      }

      const message = !configuredModels.has(candidate)
        ? `[frogbot] Agent '${agent.slug}' ${field} '${candidate}' is not configured.`
        : !chatModels.has(candidate)
          ? `[frogbot] Agent '${agent.slug}' ${field} '${candidate}' is not chat-capable.`
          : undefined;

      if (message) {
        if (mode === 'runtime') throw new Error(message);

        // eslint-disable-next-line no-console -- build-time config warnings go to the terminal
        console.warn(message);
      }
    }

    let agentTools: AnyTool[] | undefined;
    let skillLines: string[] = [];
    let mcp: MCPServer[] = [];
    if (agent.tools !== undefined) {
      if (!Array.isArray(agent.tools)) {
        throw new Error(`[frogbot] Agent '${agent.slug}' tools must be an array when configured.`);
      }

      agentTools = sanitizeToolList(agent.tools, `Agent '${agent.slug}'`);
      mcp = sanitizeMCPServers(agent.tools, `Agent '${agent.slug}'`);
    }

    if (agent.inheritTools !== false && rootMCP.length > 0) {
      const names = new Set(mcp.map(({ name }) => name));

      for (const { name } of rootMCP) {
        if (names.has(name)) {
          // eslint-disable-next-line no-console -- build-time config warnings go to the terminal
          console.warn(
            `[frogbot] Agent '${agent.slug}' MCP server '${name}' shadows root MCP server '${name}'.`,
          );
        }
      }

      mcp = [...rootMCP.filter(({ name }) => !names.has(name)), ...mcp];
    }

    if (agent.inheritTools !== false && rootTools.length > 0) {
      const agentToolSlugs = new Set(agentTools?.map(({ slug }) => slug));

      for (const slug of agentToolSlugs) {
        if (rootTools.some((tool) => tool.slug === slug)) {
          // eslint-disable-next-line no-console -- build-time config warnings go to the terminal
          console.warn(
            `[frogbot] Agent '${agent.slug}' tool '${slug}' shadows root tool '${slug}'.`,
          );
        }
      }

      const inheritedTools = rootTools.filter(({ slug }) => !agentToolSlugs.has(slug));
      agentTools = [...inheritedTools, ...(agentTools ?? [])];
      agent = { ...agent, tools: agentTools };
    } else if (agentTools !== undefined) {
      agent = { ...agent, tools: agentTools };
    }

    if (agent.skills !== undefined) {
      if (!Array.isArray(agent.skills)) {
        throw new Error(`[frogbot] Agent '${agent.slug}' skills must be an array when configured.`);
      }

      sanitizeSkills(agent.slug, agent.skills);
    }

    if (agent.repoContext !== undefined && typeof agent.repoContext !== 'boolean') {
      throw new Error(`[frogbot] Agent '${agent.slug}' repoContext must be a boolean.`);
    }

    const appSkills = agent.skills ?? [];
    const repoSkills = repoContextOn({ ...agent, tools: agentTools ?? [] });

    if (appSkills.length > 0 || repoSkills) {
      const toolSlugs = new Set(agentTools?.map(({ slug }) => slug));

      for (const slug of ['list_skills', 'load_skill', 'load_skill_resource']) {
        if (toolSlugs.has(slug)) {
          throw new Error(`[frogbot] Tool slug '${slug}' is reserved for agent skills.`);
        }
      }

      skillLines = appSkills.map(
        ({ slug, description }) => `- **${slug}**${description ? `: ${description}` : ''}`,
      );

      agentTools = [
        ...(agentTools ?? []),
        ...buildSkillTools(repoSkills ? withRepoSkills(appSkills) : () => appSkills),
      ];
    }

    agentTools = withArtifactTools({
      artifacts: agent.artifacts,
      slug: agent.slug,
      tools: agentTools,
    });

    agentTools = withMemoryTools({
      memory: agent.memory,
      root: memory,
      slug: agent.slug,
      tools: agentTools,
    });

    agentTools = withChatSearchTools({
      chatSearch: agent.chatSearch,
      slug: agent.slug,
      tools: agentTools,
    });

    if (agent.triggers !== undefined) {
      if (!Array.isArray(agent.triggers)) {
        throw new Error(
          `[frogbot] Agent '${agent.slug}' triggers must be an array when configured.`,
        );
      }

      const triggerSlugs = new Set<string>();

      for (const trigger of agent.triggers) {
        if (isRecord(trigger) && 'trigger' in trigger) continue;
        if (
          !isRecord(trigger) ||
          trigger.type !== 'schedule' ||
          typeof trigger.slug !== 'string' ||
          !trigger.slug.trim()
        ) {
          throw new Error(
            `[frogbot] Every trigger in agent '${agent.slug}' requires type 'schedule' and a slug.`,
          );
        }

        if (!isURLSafeSlug(trigger.slug)) {
          throw new Error(
            `[frogbot] Trigger slug '${trigger.slug}' in agent '${agent.slug}' is not URL-safe.`,
          );
        }

        if (triggerSlugs.has(trigger.slug)) {
          throw new Error(
            `[frogbot] Duplicate trigger slug '${trigger.slug}' in agent '${agent.slug}'.`,
          );
        }

        triggerSlugs.add(trigger.slug);
        const hasPrompt = typeof trigger.prompt === 'string';
        const hasHandler = typeof trigger.handler === 'function';
        if (hasPrompt === hasHandler) {
          throw new Error(
            `[frogbot] Trigger '${trigger.slug}' in agent '${agent.slug}' requires exactly one of prompt or handler.`,
          );
        }

        if (hasPrompt && !(trigger.prompt as string).trim()) {
          throw new Error(
            `[frogbot] Trigger '${trigger.slug}' in agent '${agent.slug}' requires a non-empty prompt.`,
          );
        }

        resolveScheduleCron(trigger.schedule, `Trigger '${trigger.slug}' in agent '${agent.slug}'`);
      }
    }

    return {
      ...agent,
      coordinator: resolveCoordinator(agent),
      model: {
        default: modelId,
        options: [...new Set([modelId, ...modelOptions])] as AgentModelId[],
      },
      access: agent.access ?? defaultAccessFn,
      tools: agentTools,
      ...(mcp.length > 0 ? { mcp } : {}),
      ...(skillLines.length > 0 ? { skillLines } : {}),
    };
  });
}
