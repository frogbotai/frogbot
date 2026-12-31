import { toAskTarget } from '../askAgent/targets.js';
import type { AgentConfig, AgentCoordinator, SanitizedAgentConfig } from '../types.js';
import { THREAD_TOOL_SLUGS, threadTools } from './tools.js';

/** Turns an agent's `coordinator`, a list of slugs or an object, into the object. */
export function resolveCoordinator({
  slug,
  coordinator,
}: Pick<AgentConfig, 'slug' | 'coordinator'>): AgentCoordinator | undefined {
  if (coordinator === undefined) return undefined;

  const resolved = Array.isArray(coordinator)
    ? { agents: coordinator }
    : (coordinator as AgentCoordinator | null);

  if (!Array.isArray(resolved?.agents)) {
    throw new Error(
      `[frogbot] Agent '${slug}' coordinator must be an array of agent slugs or \`{ agents: [...] }\`.`,
    );
  }

  return resolved;
}

/** Checks each agent's `coordinator` and gives the agents that have it the thread tools. */
export function withThreadTools(
  agents: SanitizedAgentConfig[] | undefined,
): SanitizedAgentConfig[] | undefined {
  const bySlug = new Map(agents?.map((agent) => [agent.slug, agent]));

  return agents?.map((agent) => {
    const { coordinator } = agent;

    if (coordinator === undefined) return agent;

    const fail = (problem: string) =>
      new Error(`[frogbot] Agent '${agent.slug}' coordinator ${problem}.`);

    for (const key of ['maxActive', 'maxWakes'] as const) {
      const value = coordinator[key];

      if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
        throw fail(`\`${key}\` must be a whole number of 1 or more`);
      }
    }

    for (const [index, slug] of coordinator.agents.entries()) {
      const problem =
        typeof slug !== 'string' || !bySlug.has(slug)
          ? 'is not a configured agent'
          : coordinator.agents.indexOf(slug) !== index
            ? 'is listed twice'
            : bySlug.get(slug)!.mode === 'primary'
              ? "is mode 'primary', so other agents can't start it"
              : undefined;

      if (problem) throw fail(`names '${String(slug)}', which ${problem}`);
    }

    const [first, ...rest] = coordinator.agents.map((slug) =>
      toAskTarget({ slug, profile: bySlug.get(slug)!.profile }),
    );

    if (!first) throw fail('needs at least one agent');

    const taken = agent.tools?.find((tool) => THREAD_TOOL_SLUGS.includes(tool.slug));

    if (taken) {
      throw new Error(`[frogbot] Tool slug '${taken.slug}' is reserved for agent \`coordinator\`.`);
    }

    return {
      ...agent,
      tools: [...(agent.tools ?? []), ...threadTools({ targets: [first, ...rest] })],
    };
  });
}
