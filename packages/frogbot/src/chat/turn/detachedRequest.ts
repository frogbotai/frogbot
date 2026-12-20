import type { FrogBotRequest } from '../../types/request.js';

/**
 * `req` with `signal` replaced by a turn's own abort signal, so code that checks `req.signal`
 * during the turn, such as a piece call or a token refresh, outlives the HTTP request. Everything
 * else, including writes such as Payload's `transactionID`, still reaches `req` itself.
 */
export function detachedRequest(req: FrogBotRequest, signal: AbortSignal): FrogBotRequest {
  return new Proxy(req, {
    get: (target, key) => {
      if (key === 'signal') return signal;

      const value: unknown = Reflect.get(target, key, target);

      return typeof value === 'function' && !Object.hasOwn(target, key)
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}
