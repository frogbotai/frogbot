import {
  commitTransaction as payloadCommitTransaction,
  initTransaction as payloadInitTransaction,
  killTransaction as payloadKillTransaction,
} from 'payload';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';

/**
 * Starts a database transaction on `req`, so every write that gets `req` joins it. Returns `true`
 * only when it started one; when `req` already carries a transaction, it returns `false` and the
 * caller must leave committing and rolling back to whoever started it.
 *
 * @example
 * const owns = await initTransaction(req);
 * try {
 *   await req.frogbot.update({ collection: 'orders', id, data, req });
 *   if (owns) await commitTransaction(req);
 * } catch (error) {
 *   if (owns) await killTransaction(req);
 *   throw error;
 * }
 */
export function initTransaction(req: FrogBotRequest): Promise<boolean> {
  return payloadInitTransaction(toPayloadRequest(req));
}

/** Commits the transaction `initTransaction` started on `req`, and removes it from `req`. */
export function commitTransaction(req: FrogBotRequest): Promise<void> {
  return payloadCommitTransaction(toPayloadRequest(req));
}

/** Rolls back the transaction `initTransaction` started on `req`, and removes it from `req`. */
export function killTransaction(req: FrogBotRequest): Promise<void> {
  return payloadKillTransaction(toPayloadRequest(req));
}
