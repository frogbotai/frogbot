import { toAskTarget } from '../askAgent/targets.js';
import type { SanitizedAgentConfig } from '../types.js';
import { THREAD_TOOL_SLUGS, threadTools } from './tools.js';

/** Checks each agent's `threads` and gives the agents that have it the thread tools. */
export function withThreadTools(
  agents: SanitizedAgentConfig[] | undefined,
): SanitizedAgentConfig[] | undefined {
  const bySlug = new Map(agents?.map((agent) => [agent.slug, agent]));

  return agents?.map((agent) => {
    const { threads } = agent;

    if (threads === undefined) return agent;

    const fail = (problem: string) =>
      new Error(`[frogbot] Agent '${agent.slug}' threads ${problem}.`);

    if (typeof threads !== 'object' || threads === null || !Array.isArray(threads.agents)) {
      throw fail('must be `{ agents: [...] }`, the slugs of the agents a thread may run');
    }

    for (const key of ['maxActive', 'maxWakes'] as const) {
      const value = threads[key];

      if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
        throw fail(`\`${key}\` must be a whole number of 1 or more`);
      }
    }

    for (const [index, slug] of threads.agents.entries()) {
      const problem =
        typeof slug !== 'string' || !bySlug.has(slug)
          ? 'is not a configured agent'
          : threads.agents.indexOf(slug) !== index
            ? 'is listed twice'
            : bySlug.get(slug)!.mode === 'primary'
              ? "is mode 'primary', so other agents can't start it"
              : undefined;

      if (problem) throw fail(`names '${String(slug)}', which ${problem}`);
    }

    const [first, ...rest] = threads.agents.map((slug) =>
      toAskTarget({ slug, profile: bySlug.get(slug)!.profile }),
    );

    if (!first) throw fail('needs at least one agent in `agents`');

    const taken = agent.tools?.find((tool) => THREAD_TOOL_SLUGS.includes(tool.slug));

    if (taken) {
      throw new Error(`[frogbot] Tool slug '${taken.slug}' is reserved for agent \`threads\`.`);
    }

    return {
      ...agent,
      tools: [...(agent.tools ?? []), ...threadTools({ targets: [first, ...rest] })],
    };
  });
}
