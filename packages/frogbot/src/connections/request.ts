import { frogbotError } from '../errors/catalog.js';
import type { FrogBotRequest } from '../types/request.js';

export function routeParam(req: FrogBotRequest, name: string): string | undefined {
  const value = req.routeParams?.[name];

  return typeof value === 'string' && value ? value : undefined;
}

/** The signed-in user. Throws unless they belong to `userSlug`, the collection that links accounts. */
export function requireUser({
  req,
  userSlug,
  headers,
}: {
  req: FrogBotRequest;
  userSlug: string;
  headers?: Headers;
}): NonNullable<FrogBotRequest['user']> {
  if (!req.user) throw frogbotError('auth.unauthenticated', { headers });

  if (req.user.collection !== userSlug) {
    throw frogbotError('auth.forbidden', { detail: 'Access denied.', headers });
  }

  return req.user;
}
