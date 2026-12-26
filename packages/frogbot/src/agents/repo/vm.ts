import { findChatVM, wakeChatVM } from '../../tools/coding/vm.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { RepoTarget } from './files.js';

/**
 * The chat's VM, read as the run's user, or `undefined` when it has none. It never creates one. A VM that isn't running
 * counts as none, unless `wake` starts or resumes it, as a tool the model called does.
 */
export async function runningChatVM({
  req,
  agent,
  overrideAccess,
  wake = false,
}: {
  req: FrogBotRequest;
  agent: { chatId?: number | string };
  overrideAccess: boolean;
  wake?: boolean;
}): Promise<RepoTarget | undefined> {
  if (agent.chatId === undefined) return undefined;

  const vm = await findChatVM({ req, chatId: agent.chatId, overrideAccess });

  if (!vm || (vm.state !== 'running' && !wake)) return undefined;

  return { req, overrideAccess, id: await wakeChatVM({ req, overrideAccess }, vm) };
}
