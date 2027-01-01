import type { KVAdapterResult } from 'payload';

import { resolveScheduleTasks } from '../agents/resolveScheduleTasks.js';
import type { AgentConfig } from '../agents/types.js';
import { resolveChannelTask } from '../channels/task.js';
import { withResumeTask } from '../chat/turn/resume.js';
import { resolveTurnTask } from '../chat/turn/task.js';
import { usesThreads } from '../chat/turn/threadWakes.js';
import { usesJobTurns } from '../chat/turn/usesJobTurns.js';
import { resolveAIFieldTask } from '../fields/baseFields/ai/task.js';
import { resolveJobsConfig } from '../jobs/config.js';
import { resolveKVCleanupTask } from '../kv/resolveCleanupTask.js';
import { resolvePollTasks } from '../triggers/poll.js';
import { resolveTriggerTasks } from '../triggers/task.js';
import type { IngressRegistry } from '../triggers/types.js';
import { resolveFrogBotRunner } from './resolveFrogBotRunner.js';
import { assertJobs } from './sanitizeJobs.js';
import type { FrogBotConfig } from './types.js';

/** The app's jobs plus the tasks its features need, checked, with FrogBot's runner for their queues. */
export function resolveJobs({
  config,
  agents,
  triggers,
  kv,
}: {
  config: FrogBotConfig;
  agents?: AgentConfig[];
  triggers: IngressRegistry;
  kv: KVAdapterResult;
}) {
  let jobs = resolveJobsConfig(config.jobs);

  if (usesJobTurns({ ai: config.ai, agents })) jobs = resolveTurnTask(jobs);
  else if (usesThreads({ agents })) jobs = withResumeTask(jobs);

  if (agents?.some((agent) => agent.channels?.length)) jobs = resolveChannelTask(jobs);

  jobs = resolveScheduleTasks({ agents, jobs });

  if (Object.keys(triggers).length) {
    jobs = resolveTriggerTasks(jobs);
    jobs = resolvePollTasks({ registry: triggers, jobs });
  }

  jobs = resolveKVCleanupTask({ kv, jobs });
  jobs = resolveAIFieldTask({ collections: config.collections, jobs });

  assertJobs(jobs);

  return resolveFrogBotRunner({ agents, jobs, triggers });
}
