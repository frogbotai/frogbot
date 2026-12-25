import type { SanitizedConfig } from 'payload';

import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotRequest } from '../../types/request.js';

/**
 * The address a provider sends people back to: `path` and `callback` under the API route, on the app's `serverURL` or
 * the request's own origin. Throws `oauth.configuration` when either setting can't be part of a plain address.
 */
export function oauthCallbackURL({
  config,
  req,
  path,
}: {
  config: SanitizedConfig;
  req: FrogBotRequest;
  path: string[];
}): string {
  const server = URL.parse(config.serverURL || new URL(req.url!).origin);

  if (
    !server ||
    !['http:', 'https:'].includes(server.protocol) ||
    server.username ||
    server.password ||
    server.search ||
    server.hash
  ) {
    throw frogbotError('oauth.configuration');
  }

  const prefix = config.routes.api.replace(/\/+$/, '');

  if (
    prefix &&
    (!prefix.startsWith('/') || prefix.startsWith('//') || /[\\\p{Cc}?#]/u.test(prefix))
  ) {
    throw frogbotError('oauth.configuration');
  }

  return new URL([prefix, ...path.map(encodeURIComponent), 'callback'].join('/'), server.origin)
    .href;
}
