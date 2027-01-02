import { isCodingTool } from '../../tools/coding/options.js';
import type { AnyTool } from '../../tools/types.js';

/** Whether the agent reads its chat's repo: `repoContext` isn't `false` and it has a coding tool to work there with. */
export function repoContextOn(agent: {
  repoContext?: boolean;
  tools?: readonly (AnyTool | object)[];
}): boolean {
  return agent.repoContext !== false && (agent.tools ?? []).some((tool) => isCodingTool(tool));
}
