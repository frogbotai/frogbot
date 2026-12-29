import type { JSONValue } from 'ai';

import { createProviderOptions } from '../../../shared/providerOptions.js';
import { collectPassthroughParams, parsePromptCachingOptions } from '../../../utils/params.js';
import { type MessagesRequest, messagesRequestSchema } from '../schema.js';

const HANDLED_PARAMS = new Set(Object.keys(messagesRequestSchema.shape));

type McpServer = NonNullable<MessagesRequest['mcp_servers']>[number];

type Container = Exclude<NonNullable<MessagesRequest['container']>, string>;

type Skill = NonNullable<Container['skills']>[number];

export function toProviderOptions(
  body: MessagesRequest,
): Record<string, Record<string, JSONValue>> {
  const effort = body.output_config?.effort;
  const gateway = body.providerOptions?.gateway as Record<string, JSONValue> | null | undefined;

  return {
    ...createProviderOptions({
      providerName: 'unknown',
      options: {
        ...collectPassthroughParams(body, HANDLED_PARAMS),
        ...(effort && { reasoning_effort: effort }),
        service_tier: body.service_tier,
        ...parsePromptCachingOptions({ cache_control: body.cache_control }),
      },
    }),
    ...createProviderOptions({
      providerName: 'anthropic',
      options: {
        thinking: toThinking(body.thinking),
        disableParallelToolUse: parallelToolUseDisabled(body.tool_choice),
        mcpServers: body.mcp_servers?.length ? body.mcp_servers.map(toMcpServer) : undefined,
        container: toContainer(body.container),
      },
    }),
    ...(gateway && { gateway }),
  };
}

function toThinking(thinking: MessagesRequest['thinking']): JSONValue | undefined {
  return (
    thinking && {
      type: thinking.type,
      budgetTokens: thinking.budget_tokens ?? undefined,
      display: typeof thinking.display === 'string' ? thinking.display : undefined,
    }
  );
}

function parallelToolUseDisabled(toolChoice: unknown): boolean | undefined {
  const { disable_parallel_tool_use: disabled } = (toolChoice ?? {}) as Record<string, unknown>;

  return typeof disabled === 'boolean' ? disabled : undefined;
}

function toMcpServer(server: McpServer): JSONValue {
  const { tool_configuration: tools } = server;

  return {
    type: server.type,
    name: server.name,
    url: server.url,
    authorizationToken: server.authorization_token ?? undefined,
    toolConfiguration: tools
      ? {
          enabled: tools.enabled ?? undefined,
          allowedTools: tools.allowed_tools ?? undefined,
        }
      : undefined,
  };
}

function toContainer(container: MessagesRequest['container']): JSONValue | undefined {
  if (container == null) return undefined;
  if (typeof container === 'string') return { id: container };

  return { id: container.id ?? undefined, skills: container.skills?.map(toSkill) };
}

function toSkill({ type, version, skill_id: id }: Skill): JSONValue {
  return {
    type,
    version: version ?? undefined,
    ...(id != null &&
      (type === 'custom' ? { providerReference: { anthropic: id } } : { skillId: id })),
  };
}
