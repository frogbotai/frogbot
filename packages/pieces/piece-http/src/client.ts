import { assertPublicAddress } from './address.js';

const MAX_REDIRECTS = 10;

type HttpRequest = {
  url: URL;
  init: RequestInit;
  followRedirects?: boolean;
  allowPrivateNetwork: boolean;
};

/**
 * Sends a request and follows redirects one hop at a time, so that with `allowPrivateNetwork` off every hop's
 * address is checked before it is fetched.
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

    if (!allowPrivateNetwork) await assertPublicAddress(current);
    const response = await fetch(current, { ...currentInit, redirect: 'manual' });
    const location = response.headers.get('location');
    if (!followRedirects || !location || response.status < 300 || response.status >= 400) {
      return response;
    }

    await response.body?.cancel().catch(() => undefined);
    const next = new URL(location, current);
    if (next.origin !== current.origin) {
      const headers = new Headers(currentInit.headers);
      headers.delete('authorization');
      headers.delete('cookie');
      currentInit = { ...currentInit, headers };
    }

    current = next;
    if (response.status === 303 || (response.status !== 307 && response.status !== 308)) {
      if (currentInit.method !== 'GET' && currentInit.method !== 'HEAD') {
        const headers = new Headers(currentInit.headers);
        headers.delete('content-type');
        currentInit = { ...currentInit, method: 'GET', body: undefined, headers };
      }
    }
  }

  throw new Error(`Refused to fetch ${url.href}: more than ${MAX_REDIRECTS} redirects.`);
}
