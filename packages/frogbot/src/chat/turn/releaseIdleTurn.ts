import type { FrogBotRequest } from '../../types/request.js';
import { promoteQueuedMessage } from './queue.js';
import type { TurnHold } from './state.js';
import { findStopRequestedAt, releaseTurn } from './state.js';
import type { TurnOutcome } from './threadStatus.js';
import type { TurnClaim } from './types.js';

/**
 * Returns `claim`'s turn to idle and runs the next queued message. A turn someone stopped, here or
 * on another instance, holds the messages queued before the Stop and runs only one sent after it.
 * Without `lease`, as for a job turn that failed before it streamed, only a Stop holds the queue.
 * `outcome` says how the turn ended; leave it out when no turn ran, as for a compaction.
 */
export async function releaseIdleTurn({
  req,
  claim,
  lease,
  outcome,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  lease?: TurnHold;
  outcome?: TurnOutcome;
}): Promise<void> {
  const stoppedAt = await findStopRequestedAt({ req, claim });

  if (!(await releaseTurn({ req, claim, state: 'idle', ...(outcome ? { outcome } : {}) }))) {
    return;
  }

  if (stoppedAt) await promoteQueuedMessage({ req, chatId: claim.chatId, after: stoppedAt });
  else if (!lease?.stopped()) await promoteQueuedMessage({ req, chatId: claim.chatId });
}
