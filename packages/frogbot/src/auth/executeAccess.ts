import { Forbidden } from 'payload';

import type { Access, AccessResult } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';

/** The first argument of `executeAccess`. */
export type ExecuteAccessProps = {
  data?: unknown;
  /** Return `false` instead of throwing `Forbidden` when access is denied. */
  disableErrors?: boolean;
  id?: number | string;
  isReadingStaticFile?: boolean;
  req: FrogBotRequest;
  /** The collection the access function belongs to. */
  slug: string;
};

/**
 * Runs an access function, such as `req.frogbot.collections.posts.config.access.read`, and
 * throws `Forbidden` when it denies. With no function, any signed-in user is allowed. Returns
 * the function's result, which can be a `Where` that narrows what the user may see.
 *
 * @example
 * const { access } = req.frogbot.collections.posts.config;
 * await executeAccess({ req, id, slug: 'posts' }, access.update);
 */
export async function executeAccess(
  { id, slug, data, disableErrors, isReadingStaticFile = false, req }: ExecuteAccessProps,
  access?: Access,
): Promise<AccessResult> {
  const result = access
    ? await access({ id, slug, data, isReadingStaticFile, req })
    : Boolean(req.user);

  if (!result && !disableErrors) throw new Forbidden(req.t);

  return result;
}
