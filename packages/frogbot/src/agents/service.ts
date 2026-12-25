import type { ReasoningVariant } from '@frogbotai/gateway';
import type { AgentModelNotice } from '@frogbotai/protocol';
import { getTranslation } from '@payloadcms/translations';

import { type IconName, iconNames } from '../admin/icons.js';
import { canUseAIModel } from '../ai/access.js';
import { resolveModelInputs } from '../ai/modelInputs.js';
import { resolveModelName } from '../ai/modelName.js';
import { linkedNotices, narrowToLinkedModels } from '../ai/providerModels.js';
import { resolveModelReasoning } from '../ai/reasoning.js';
import { resolveModel } from '../ai/resolve.js';
import type { SanitizedAIConfig } from '../ai/types.js';
import { keepsOwnRow } from '../chat/turn/summaries.js';
import type { ManifestResponse } from '../chat/types.js';
import { frogbotError } from '../errors/catalog.js';
import { isFrogBotError } from '../errors/FrogBotError.js';
import { mcpConnectionsOf } from '../mcp/connections.js';
import { resolveMCPTools } from '../mcp/tools.js';
import { pieceInstanceDefinition, pieceToolInstance } from '../pieces/definePiece.js';
import { isClientTool } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import type {
  AgentInstance,
  AgentManifest,
  AgentManifestEntry,
  AgentModelId,
  AgentSelection,
} from './types.js';

export type ResolvedAgentSelection = {
  model: string;
  variant?: ReasoningVariant;
};

export function getAgent({ req, slug }: { req: FrogBotRequest; slug?: string }): AgentInstance {
  const agent = slug ? req.frogbot.agents[slug] : undefined;
  if (!agent) {
    throw frogbotError('agent.not-found', `Agent '${slug ?? ''}' not found.`);
  }

  return agent;
}

export async function assertAgentAccess({
  req,
  agent,
}: {
  req: FrogBotRequest;
  agent: AgentInstance;
}): Promise<void> {
  const access =
    agent.config.access ?? (({ req: current }: { req: FrogBotRequest }) => !!current.user);

  let allowed: unknown;

  try {
    allowed = await access({ req, agent });
  } catch (error) {
    req.frogbot.logger.error({ err: error, agent: agent.slug }, '[frogbot] Agent access threw');

    throw frogbotError('agent.access-error', {
      detail: `Access function for agent '${agent.slug}' threw. The server log has the error.`,
      cause: error,
    });
  }

  if (allowed) return;

  if (!req.user) {
    throw frogbotError('auth.unauthenticated', `Agent '${agent.slug}' needs a signed-in user.`);
  }

  throw frogbotError('agent.access-denied', `Access denied for agent '${agent.slug}'.`);
}

/** Refuses a person's chat turn to a `subagent` agent, which only other agents call. */
export function assertChattable({ agent }: { agent: AgentInstance }): void {
  if (agent.config.mode !== 'subagent') return;

  throw frogbotError(
    'agent.subagent-only',
    `Agent '${agent.slug}' is mode 'subagent': only other agents can call it.`,
  );
}

/** Refuses another agent's call to a `primary` agent, which only people chat with. */
export function assertCallable({ agent }: { agent: AgentInstance }): void {
  if (agent.config.mode !== 'primary') return;

  throw frogbotError(
    'agent.primary-only',
    `Agent '${agent.slug}' is mode 'primary': only people chat with it.`,
  );
}

/** Whether `error` is `assertAgentAccess` refusing the caller, as opposed to failing. */
export function isAgentAccessDenial(error: unknown): boolean {
  return (
    isFrogBotError(error, 'agent.access-denied') || isFrogBotError(error, 'auth.unauthenticated')
  );
}

const agentAccessChecked = Symbol('frogbot.agentAccessChecked');

/** Marks inner run options whose entry point already ran `assertAgentAccess`. */
export function withAgentAccessChecked<T extends object>(options: T): T {
  return { ...options, [agentAccessChecked]: true };
}

export function isAgentAccessChecked(options: object): boolean {
  return (options as { [agentAccessChecked]?: true })[agentAccessChecked] === true;
}

export async function hasAgentAccess({
  req,
  agent,
}: {
  req: FrogBotRequest;
  agent: AgentInstance;
}): Promise<boolean> {
  try {
    await assertAgentAccess({ req, agent });

    return true;
  } catch (error) {
    if (isAgentAccessDenial(error)) return false;

    throw error;
  }
}

export async function canUseAgent({
  req,
  agent,
}: {
  req: FrogBotRequest;
  agent: AgentInstance;
}): Promise<{ allowed: true } | { allowed: false; denied: 'access' | 'models' }> {
  if (!(await hasAgentAccess({ req, agent }))) return { allowed: false, denied: 'access' };

  if ((await userDefaultModel({ agent, req })) === undefined) {
    return { allowed: false, denied: 'models' };
  }

  return { allowed: true };
}

/**
 * The agents this person can chat with: neither `subagent` nor `hidden`, allowed by `access`, and
 * with a model they may use. `pages: true` keeps only those with an admin page, leaving out the ones
 * `admin.page: false` turns off.
 */
export async function listAgents({
  req,
  pages = false,
}: {
  req: FrogBotRequest;
  pages?: boolean;
}): Promise<ManifestResponse['agents']> {
  const agents: ManifestResponse['agents'] = [];

  for (const agent of await listableAgents({ req })) {
    if (pages && agent.config.admin?.page === false) continue;

    const model = await userDefaultModel({ agent, req }).catch((error: unknown) => {
      req.frogbot.logger.error(
        { err: error, agent: agent.slug },
        '[frogbot] Agent model access threw',
      );

      return undefined;
    });

    if (model === undefined) continue;

    agents.push({
      slug: agent.slug,
      ...(agent.config.profile ? { profile: agent.config.profile } : {}),
    });
  }

  return agents;
}

async function listableAgents({
  req,
  includeHidden = false,
}: {
  req: FrogBotRequest;
  includeHidden?: boolean;
}): Promise<AgentInstance[]> {
  const listable: AgentInstance[] = [];

  for (const agent of Object.values(req.frogbot.agents)) {
    if (agent.config.mode === 'subagent' || (agent.config.hidden && !includeHidden)) continue;
    if (!(await hasAgentAccess({ req, agent }).catch(() => false))) continue;

    listable.push(agent);
  }

  return listable;
}

export async function getAgentManifest({ req }: { req: FrogBotRequest }): Promise<AgentManifest> {
  const agents: AgentManifest['agents'] = [];
  const config = req.frogbot.config.ai;
  const notices = config?.linkedProviders ? await linkedNotices({ req, config }) : {};

  for (const agent of await listableAgents({ req, includeHidden: true })) {
    const models = await userAgentModels({ agent, req });
    const defaultModel = defaultAgentModel({ agent, models });

    if (defaultModel === undefined) continue;

    const names = agentNames({ config: req.frogbot.config.ai!, models });
    const reasoning = agentReasoning({ config: req.frogbot.config.ai!, models });
    const inputs = agentInputs({ config: req.frogbot.config.ai!, models });
    const shown = agentNotices({ notices, models });
    const toolLabels = agentToolLabels({ agent, req });
    const toolIcons = agentToolIcons(agent);
    const detail = agent.config.chat?.detail;
    const ownRowTools = (agent.config.tools ?? []).filter(keepsOwnRow).map(({ slug }) => slug);
    const artifactTools = (agent.config.tools ?? []).flatMap((tool) =>
      !isClientTool(tool) && tool.artifact ? [tool.slug] : [],
    );

    const composerTools = await agentComposerTools(agent, req);

    agents.push({
      slug: agent.slug,
      label: agent.config.profile?.name ?? agent.slug,
      source: 'config',
      mode: agent.config.mode ?? 'all',
      ...(agent.config.hidden ? { hidden: true as const } : {}),
      defaultModel,
      models,
      ...(names ? { names } : {}),
      ...(reasoning ? { reasoning } : {}),
      ...(inputs ? { inputs } : {}),
      ...(shown ? { notices: shown } : {}),
      ...(asksApproval(agent) ? { approval: true as const } : {}),
      ...(toolLabels ? { toolLabels } : {}),
      ...(toolIcons ? { toolIcons } : {}),
      ...(detail ? { detail } : {}),
      ...(ownRowTools.length > 0 ? { ownRowTools } : {}),
      ...(artifactTools.length > 0 ? { artifactTools } : {}),
      ...(composerTools.length > 0 ? { composerTools } : {}),
    });
  }

  const chat = req.frogbot.config.ai?.chat;
  const pickable = agents.filter(({ hidden }) => !hidden);
  const configured = pickable.find(({ slug }) => slug === chat?.defaultAgent);

  return {
    defaultAgent: (configured ?? pickable[0])?.slug ?? '',
    agents,
    ...(chat?.pickers === false ? { pickers: false as const } : {}),
  };
}

function agentToolLabels({
  agent,
  req,
}: {
  agent: AgentInstance;
  req: FrogBotRequest;
}): AgentManifestEntry['toolLabels'] {
  const labels = (agent.config.tools ?? []).flatMap(({ slug, label }) =>
    label ? [[slug, getTranslation(label, req.i18n)] as const] : [],
  );

  return labels.length > 0 ? Object.fromEntries(labels) : undefined;
}

const MANIFEST_CATALOG_TIMEOUT = 5_000;

async function agentComposerTools(agent: AgentInstance, req: FrogBotRequest): Promise<string[]> {
  const own = (agent.config.tools ?? []).flatMap(({ slug, position }) =>
    position === 'composer' ? [slug] : [],
  );

  const servers = agent.config.mcp ?? [];
  const docks = servers.some(({ tools }) =>
    Object.values(tools ?? {}).some(({ position }) => position === 'composer'),
  );

  const connections = mcpConnectionsOf(agent);

  if (!docks || !connections) return own;

  const { composer } = await resolveMCPTools({
    agent: agent.slug,
    servers,
    connections,
    reserved: new Set((agent.config.tools ?? []).map(({ slug }) => slug)),
    abortSignal: AbortSignal.timeout(MANIFEST_CATALOG_TIMEOUT),
    logger: req.frogbot.logger,
  });

  return [...own, ...composer];
}

function agentToolIcons(agent: AgentInstance): AgentManifestEntry['toolIcons'] {
  const icons = (agent.config.tools ?? []).flatMap((tool) => {
    const piece = pieceToolInstance(tool);
    const icon = piece ? pieceInstanceDefinition(piece).icon : undefined;

    return typeof icon === 'string' && iconNames.includes(icon as IconName)
      ? [[tool.slug, icon] as const]
      : [];
  });

  return icons.length > 0 ? Object.fromEntries(icons) : undefined;
}

function asksApproval(agent: AgentInstance): boolean {
  return (
    (agent.config.tools ?? []).some((tool) => !isClientTool(tool) && !!tool.approval) ||
    (agent.config.mcp ?? []).some((server) =>
      Object.values(server.tools ?? {}).some(({ approval }) => !!approval),
    )
  );
}

function agentNotices({
  notices,
  models,
}: {
  notices: Record<string, AgentModelNotice>;
  models: readonly AgentModelId[];
}): AgentManifestEntry['notices'] {
  const shown = Object.fromEntries(
    Object.entries(notices).filter(([provider]) =>
      models.some((model) => model.startsWith(`${provider}/`)),
    ),
  );

  return Object.keys(shown).length ? shown : undefined;
}

export async function getAgentAuthorizations({
  req,
  agent,
}: {
  req: FrogBotRequest;
  agent: AgentInstance;
}) {
  return (
    req.frogbot.connections?.authorizations({
      req,
      pieces: [
        ...new Set(
          (agent.config.tools ?? []).flatMap((tool) => {
            const piece = pieceToolInstance(tool);

            return piece ? [piece] : [];
          }),
        ),
      ],
    }) ?? []
  );
}

export async function assertAgentSelection({
  agent,
  config,
  selection,
  req,
}: {
  agent: AgentInstance;
  config: SanitizedAIConfig;
  selection: AgentSelection;
  req: FrogBotRequest;
}): Promise<ResolvedAgentSelection> {
  const model = selection.model ?? (await userDefaultModel({ agent, req }));

  if (selection.model !== undefined && !agentModels(agent).includes(selection.model)) {
    throw frogbotError(
      'agent.model-not-allowed',
      `Model '${model}' is not allowed for agent '${agent.slug}'.${await allowedModels({ agent, req })}`,
    );
  }

  if (model === undefined) {
    throw frogbotError(
      'agent.no-model-available',
      `No model on agent '${agent.slug}' is allowed for this user.`,
    );
  }

  if (
    selection.model !== undefined &&
    !(await canUseAIModel({ req, method: 'generateText', model }))
  ) {
    throw frogbotError(
      'agent.model-not-allowed',
      `Model '${model}' is not allowed for this user.${await allowedModels({ agent, req })}`,
    );
  }

  if (selection.reasoning === undefined) return { model: resolveModel(model, config) };

  const variants = resolveModelReasoning({ config, model });
  const variant = variants.find(({ key }) => key === selection.reasoning);

  if (!variant) {
    throw frogbotError(
      'agent.reasoning-unavailable',
      `Reasoning option '${selection.reasoning}' is not available for model '${model}'. ${
        variants.length
          ? allowedList(variants.map(({ key }) => key))
          : 'It has no reasoning options'
      }`,
    );
  }

  return { model: resolveModel(model, config), variant };
}

async function allowedModels({
  agent,
  req,
}: {
  agent: AgentInstance;
  req: FrogBotRequest;
}): Promise<string> {
  try {
    return ` ${allowedList(await userAgentModels({ agent, req }))}`;
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, agent: agent.slug },
      '[frogbot] Model access threw while listing allowed models',
    );

    return '';
  }
}

function allowedList(values: readonly string[]): string {
  return values.length
    ? `Allowed: ${values.map((value) => `'${value}'`).join(', ')}`
    : 'Allowed: none';
}

function agentModels(agent: AgentInstance): readonly AgentModelId[] {
  return agent.config.model.options;
}

export async function userAgentModels({
  agent,
  req,
}: {
  agent: AgentInstance;
  req: FrogBotRequest;
}): Promise<AgentModelId[]> {
  const models: AgentModelId[] = [];

  for (const model of agentModels(agent)) {
    if (await canUseAIModel({ req, method: 'generateText', model })) models.push(model);
  }

  const config = req.frogbot.config.ai;

  return config?.linkedProviders ? narrowToLinkedModels({ req, config, models }) : models;
}

function defaultAgentModel({
  agent,
  models,
}: {
  agent: AgentInstance;
  models: AgentModelId[];
}): AgentModelId | undefined {
  return models.includes(agent.config.model.default) ? agent.config.model.default : models[0];
}

export async function userDefaultModel({
  agent,
  req,
}: {
  agent: AgentInstance;
  req: FrogBotRequest;
}): Promise<AgentModelId | undefined> {
  return defaultAgentModel({ agent, models: await userAgentModels({ agent, req }) });
}

function agentNames({
  config,
  models,
}: {
  config: SanitizedAIConfig;
  models: AgentModelId[];
}): AgentManifestEntry['names'] {
  const names: NonNullable<AgentManifestEntry['names']> = {};

  for (const model of models) {
    const name = resolveModelName({ config, model });

    if (name?.trim()) names[model] = name;
  }

  return Object.keys(names).length === 0 ? undefined : names;
}

function agentReasoning({
  config,
  models,
}: {
  config: SanitizedAIConfig;
  models: AgentModelId[];
}): AgentManifestEntry['reasoning'] {
  const reasoning: NonNullable<AgentManifestEntry['reasoning']> = {};

  for (const model of models) {
    const variants = resolveModelReasoning({ config, model });

    if (variants.length > 0) reasoning[model] = variants.map(({ key, label }) => ({ key, label }));
  }

  return Object.keys(reasoning).length === 0 ? undefined : reasoning;
}

function agentInputs({
  config,
  models,
}: {
  config: SanitizedAIConfig;
  models: AgentModelId[];
}): AgentManifestEntry['inputs'] {
  const inputs: NonNullable<AgentManifestEntry['inputs']> = {};

  for (const model of models) {
    const resolved = resolveModelInputs({ config, model }).inputs;

    if (resolved) inputs[model] = resolved;
  }

  return Object.keys(inputs).length === 0 ? undefined : inputs;
}
