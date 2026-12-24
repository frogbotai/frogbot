import { findChatVM } from '../../tools/coding/vm.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { RepoTarget } from './files.js';

/** The chat's VM when it is running, read as the run's user, or `undefined`. It never creates or starts one. */
export async function runningChatVM({
  req,
  agent,
  overrideAccess,
}: {
  req: FrogBotRequest;
  agent: { chatId?: number | string };
  overrideAccess: boolean;
}): Promise<RepoTarget | undefined> {
  if (agent.chatId === undefined) return undefined;

  const vm = await findChatVM({ req, chatId: agent.chatId, overrideAccess });

  return vm?.state === 'running' ? { req, overrideAccess, id: vm.id } : undefined;
}
