import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import {
  cancelResponseBody,
  DownloadError,
  readResponseWithSizeLimit,
} from '@ai-sdk/provider-utils';
import type { Experimental_DownloadFunction } from 'ai';

import { GatewayError } from '../errors/gatewayError.js';

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

/**
 * Drop-in `experimental_download` for `generateText`/`streamText`.
 * Model-supported URLs pass through (`null`); everything else is fetched
 * through the SSRF gate above.
 */
export const guardedDownload: Experimental_DownloadFunction = (requestedDownloads) =>
  Promise.all(
    requestedDownloads.map(async (requested) =>
      requested.isUrlSupportedByModel ? null : await fetchPublicUrl(requested.url),
    ),
  );

function downloadRejected(url: URL, reason: string): GatewayError {
  return new GatewayError({
    message: `Cannot fetch remote URL "${url}": ${reason}.`,
    status: 400,
    code: 'invalid_request_body',
  });
}

/** Throws unless the URL is https and every resolved address is public. */
export async function assertPublicHttpsUrl(url: URL): Promise<void> {
  if (url.protocol !== 'https:') {
    throw downloadRejected(url, `scheme "${url.protocol}" is not allowed (https only)`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '');

  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw downloadRejected(url, 'address is private, loopback, or link-local');
    }

    return;
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw downloadRejected(url, 'hostname could not be resolved');
  }

  if (addresses.length === 0) {
    throw downloadRejected(url, 'hostname could not be resolved');
  }

  for (const { address } of addresses) {
    if (isPrivateAddress(address)) {
      throw downloadRejected(
        url,
        'hostname resolves to a private, loopback, or link-local address',
      );
    }
  }
}

/** True for loopback, RFC-1918, link-local, CGNAT, and reserved ranges (v4 + v6). */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIPv4(address);
  if (version === 6) return isPrivateIPv6(address);

  return true;
}

function isPrivateIPv4(address: string): boolean {
  const octets = address.split('.').map(Number);
  const [a, b] = octets as [number, number];
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && octets[2] === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;

  return false;
}

function isPrivateIPv6(address: string): boolean {
  const lower = address.toLowerCase();

  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped?.[1]) return isPrivateIPv4(mapped[1]);

  if (lower === '::' || lower === '::1') return true;
  if (/^fe[89ab]/.test(lower)) return true;
  if (/^f[cd]/.test(lower)) return true;

  return false;
}

async function fetchPublicUrl(
  url: URL,
): Promise<{ data: Uint8Array; mediaType: string | undefined }> {
  let current = url;

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    await assertPublicHttpsUrl(current);

    let response: Response;
    try {
      response = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
    } catch {
      throw downloadRejected(url, 'fetch failed or timed out');
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await cancelResponseBody(response);
      if (!location) {
        throw downloadRejected(url, 'redirect without a location header');
      }

      current = new URL(location, current);
      continue;
    }

    if (!response.ok) {
      await cancelResponseBody(response);
      throw downloadRejected(url, `upstream returned status ${response.status}`);
    }

    return {
      data: await readCapped(response, url),
      mediaType: response.headers.get('content-type') ?? undefined,
    };
  }

  throw downloadRejected(url, 'too many redirects');
}

async function readCapped(response: Response, url: URL): Promise<Uint8Array> {
  try {
    return await readResponseWithSizeLimit({
      response,
      url: url.href,
      maxBytes: MAX_DOWNLOAD_BYTES,
    });
  } catch (error) {
    if (!DownloadError.isInstance(error)) throw error;

    throw downloadRejected(url, `content exceeds the ${MAX_DOWNLOAD_BYTES}-byte download limit`);
  }
}
