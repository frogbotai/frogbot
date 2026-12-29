import type { AgentConfig } from '../../agents/types.js';
import type { FrogBotConfig } from '../../config/types.js';

/** Whether some agent turn can run as a job: the app's `ai.turn.job`, or an agent's own. */
export function usesJobTurns({
  ai,
  agents,
}: {
  ai?: Pick<NonNullable<FrogBotConfig['ai']>, 'turn'>;
  agents?: readonly Pick<AgentConfig, 'turn'>[];
}): boolean {
  return ai?.turn?.job === true || (agents ?? []).some((agent) => agent.turn?.job === true);
}
