import { Agent } from 'undici';

import {
  assertPublicLiteral,
  publicAddresses,
  RefusedAddressError,
  UnresolvedHostError,
} from './address.js';

const MAX_REDIRECTS = 10;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

type HttpRequest = {
  url: URL;
  init: RequestInit;
  followRedirects?: boolean;
  allowPrivateNetwork: boolean;
};

type LookupCallback = (
  error: Error | null,
  addresses: Array<{ address: string; family: number }> | string,
  family?: number,
) => void;

const publicOnly = new Agent({
  connect: {
    lookup: (hostname: string, options: { all?: boolean }, callback: LookupCallback) => {
      publicAddresses(hostname).then(
        (addresses) =>
          options.all
            ? callback(null, addresses)
            : callback(null, addresses[0]?.address ?? '', addresses[0]?.family),
        (error: Error) => callback(error, []),
      );
    },
  },
});

function redirected(init: RequestInit, status: number, crossOrigin: boolean): RequestInit {
  const headers = new Headers(init.headers);
  if (crossOrigin) {
    for (const name of ['authorization', 'proxy-authorization', 'cookie', 'host']) {
      headers.delete(name);
    }
  }

  const toGet =
    (status === 303 && init.method !== 'HEAD') ||
    ((status === 301 || status === 302) && init.method === 'POST');

  if (!toGet) return { ...init, headers };

  for (const name of [
    'content-type',
    'content-length',
    'content-encoding',
    'content-language',
    'content-location',
  ]) {
    headers.delete(name);
  }

  return { ...init, method: 'GET', body: undefined, headers };
}

/**
 * Sends a request and follows redirects one hop at a time, so that with `allowPrivateNetwork` off every hop is
 * refused before it connects to a private address.
 */
export async function sendHttpRequest({
  url,
  init,
  followRedirects = true,
  allowPrivateNetwork,
}: HttpRequest): Promise<Response> {
  let current = url;
  let currentInit = init;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (current.protocol !== 'http:' && current.protocol !== 'https:') {
      throw new Error(`Refused to fetch ${current.href}: only http and https URLs are allowed.`);
    }

    if (!allowPrivateNetwork) assertPublicLiteral(current);
    const request: RequestInit & { dispatcher?: Agent } = {
      ...currentInit,
      redirect: 'manual',
      ...(allowPrivateNetwork ? {} : { dispatcher: publicOnly }),
    };

    const response = await fetch(current, request).catch((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      if (cause instanceof RefusedAddressError) throw new RefusedAddressError(current);
      if (cause instanceof UnresolvedHostError) throw new UnresolvedHostError(current);
      throw error;
    });

    const location = response.headers.get('location');
    if (!followRedirects || !location || !REDIRECTS.has(response.status)) {
      return response;
    }

    await response.body?.cancel().catch(() => undefined);
    const next = new URL(location, current);
    currentInit = redirected(currentInit, response.status, next.origin !== current.origin);
    current = next;
  }

  throw new Error(`Refused to fetch ${url.href}: more than ${MAX_REDIRECTS} redirects.`);
}
