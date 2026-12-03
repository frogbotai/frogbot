import type { AgentConfig, FrogBotConfig } from 'frogbot';

import { bindCompiledAccess, compiledAccess, isCompiledAccess } from './allow.js';
import type { RoleResolver } from './types.js';

type ConfiguredTool = NonNullable<AgentConfig['tools']>[number];

function bindRunAccess<T>(
  access: T,
  where: string,
  listed: ReadonlySet<string>,
  resolver: RoleResolver,
): T {
  if (!isCompiledAccess(access)) return access;

  for (const clause of access[compiledAccess].clauses) {
    if (typeof clause === 'object') {
      throw new Error(`[plugin-roles] own clauses cannot be used on ${where}.`);
    }

    if (typeof clause === 'string' && !listed.has(clause)) {
      throw new Error(`[plugin-roles] Role '${clause}' is not listed in rolesPlugin().`);
    }
  }

  return bindCompiledAccess(access, {
    booleanOnly: true,
    polymorphicOwnFields: new Set(),
    resolver,
    roles: listed,
  }) as T;
}

function bindTool<T extends ConfiguredTool>(
  tool: T,
  listed: ReadonlySet<string>,
  resolver: RoleResolver,
): T {
  if (typeof tool !== 'object' || !('access' in tool) || !isCompiledAccess(tool.access)) {
    return tool;
  }

  const slug = 'slug' in tool ? String(tool.slug) : 'a tool';

  return { ...tool, access: bindRunAccess(tool.access, `tool '${slug}'`, listed, resolver) };
}

/** Validates and binds `allow()` on agent access and on server tool access, root and per agent. */
export function bindAgents(
  config: FrogBotConfig,
  listed: ReadonlySet<string>,
  resolver: RoleResolver,
): Pick<FrogBotConfig, 'agents' | 'tools'> {
  return {
    ...(config.tools
      ? { tools: config.tools.map((tool) => bindTool(tool, listed, resolver)) }
      : {}),
    ...(config.agents
      ? {
          agents: config.agents.map((agent) => ({
            ...agent,
            ...(agent.access
              ? {
                  access: bindRunAccess(agent.access, `agent '${agent.slug}'`, listed, resolver),
                }
              : {}),
            ...(agent.tools
              ? { tools: agent.tools.map((tool) => bindTool(tool, listed, resolver)) }
              : {}),
          })),
        }
      : {}),
  };
}
