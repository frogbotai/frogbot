import type { FrogBotSanitizedConfig } from '../../config/sanitized.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotRequest } from '../../types/request.js';

/**
 * A route setting as the start of a path, without a trailing slash. Throws `oauth.configuration` when it can't start one.
 */
export function routePrefix(route: string): string {
  const prefix = route.replace(/\/+$/, '');

  if (
    prefix &&
    (!prefix.startsWith('/') || prefix.startsWith('//') || /[\\\p{Cc}?#]/u.test(prefix))
  ) {
    throw frogbotError('oauth.configuration');
  }

  return prefix;
}

/**
 * The address a provider sends people back to: `path` and `callback` under the API route, on the app's `serverURL` or
 * the request's own origin. Throws `oauth.configuration` when either setting can't be part of a plain address.
 */
export function oauthCallbackURL({
  config,
  req,
  path,
}: {
  config: Pick<FrogBotSanitizedConfig, 'routes' | 'serverURL'>;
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

  const callback = [routePrefix(config.routes.api), ...path.map(encodeURIComponent), 'callback'];

  return new URL(callback.join('/'), server.origin).href;
}
