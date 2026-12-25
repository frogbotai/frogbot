import type { FrogBot } from '../frogbot.js';
import type { ChannelConversationBinding, ChannelTask } from './types.js';

export const CHANNEL_TASK_SLUG = 'frogbot-run-channel-message';

export const CHANNEL_QUESTION_UPDATE_TASK_SLUG = 'frogbot-update-channel-question';

/** The queue an agent's messages from one channel run on. */
export function channelQueue(agentSlug: string, instanceSlug: string): string {
  return `frogbot-channel:${agentSlug}:${instanceSlug}`;
}

export async function queueChannelTask({
  binding,
  frogbot,
  task,
}: {
  binding: ChannelConversationBinding;
  frogbot: FrogBot;
  task: ChannelTask;
}): Promise<void> {
  await frogbot.queue({
    task: task.kind === 'update' ? CHANNEL_QUESTION_UPDATE_TASK_SLUG : CHANNEL_TASK_SLUG,
    queue: channelQueue(binding.agent.slug, binding.instance.slug),
    input: { ...task, agentSlug: binding.agent.slug, instanceSlug: binding.instance.slug },
    overrideAccess: true,
  });
}
