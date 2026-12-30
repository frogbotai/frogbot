import { describe, expect, it } from 'vitest';

import type { AgentConfig } from '../../../../packages/frogbot/src/agents/types.js';
import { resolveJobs } from '../../../../packages/frogbot/src/config/resolveJobs.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';

const worker: AgentConfig = { slug: 'worker', instructions: 'Verify.' };

const coordinator: AgentConfig = {
  slug: 'coordinator',
  instructions: 'Coordinate.',
  threads: { agents: ['worker'] },
};

function resumeTasks(agents: AgentConfig[], ai?: FrogBotConfig['ai']): string[] {
  const { tasks } = resolveJobs({
    config: { collections: [], secret: 'test', ...(ai ? { ai } : {}) } as unknown as FrogBotConfig,
    agents,
    triggers: {},
    kv: { kind: 'test' } as never,
  });

  return (tasks ?? []).flatMap(({ slug }) => (slug === 'frogbot-resume-turns' ? [slug] : []));
}

describe('the task that finishes what a stopped server left', () => {
  it('is added for threads whose turns do not run as jobs', () => {
    expect(resumeTasks([coordinator, worker])).toHaveLength(1);
  });

  it('is added once when the app has both threads and job turns', () => {
    expect(resumeTasks([coordinator, worker], { turn: { job: true } } as never)).toHaveLength(1);
  });

  it('is left out of an app with neither', () => {
    expect(resumeTasks([worker])).toEqual([]);
  });
});
