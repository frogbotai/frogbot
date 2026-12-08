import type { FrogBotRequest } from '../../types/request.js';
import { promoteQueuedMessage } from './queue.js';
import type { TurnHold } from './state.js';
import { isStopRequested, releaseTurn } from './state.js';
import type { TurnClaim } from './types.js';

/**
 * Returns `claim`'s turn to idle and runs the next queued message, unless someone stopped the
 * turn, here or on another instance: a stopped turn holds the queue.
 */
export async function releaseIdleTurn({
  req,
  claim,
  lease,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  lease: TurnHold;
}): Promise<void> {
  const stopped = lease.stopped() || (await isStopRequested({ req, claim }));

  if ((await releaseTurn({ req, claim, state: 'idle' })) && !stopped) {
    await promoteQueuedMessage({ req, chatId: claim.chatId });
  }
}
