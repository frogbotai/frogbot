import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

import { GatewayError } from '../errors/gatewayError.js';

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

const PRIVATE_IPV4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const;

const PRIVATE_IPV6 = [
  ['::', 96],
  ['::ffff:0:0:0', 96],
  ['64:ff9b:1::', 48],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const;

const blocked = new BlockList();

for (const [net, prefix] of PRIVATE_IPV4) {
  blocked.addSubnet(net, prefix, 'ipv4');
  blocked.addSubnet(`64:ff9b::${net}`, 96 + prefix, 'ipv6');
}

for (const [net, prefix] of PRIVATE_IPV6) blocked.addSubnet(net, prefix, 'ipv6');

type GuardedDownload = (
  requestedDownloads: Array<{ url: URL; isUrlSupportedByModel: boolean }>,
) => Promise<Array<{ data: Uint8Array; mediaType: string | undefined } | null>>;

/**
 * Drop-in `experimental_download` for `generateText`/`streamText`.
 * Model-supported URLs pass through (`null`); everything else is fetched
 * through the SSRF gate above.
 */
export const guardedDownload: GuardedDownload = (requestedDownloads) =>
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

/** True for loopback, RFC 1918, link-local, CGNAT and reserved IPv4 and IPv6 ranges, and for anything but an IP. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);

  return version === 0 || blocked.check(address, version === 6 ? 'ipv6' : 'ipv4');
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
      await response.body?.cancel().catch(() => undefined);
      if (!location) {
        throw downloadRejected(url, 'redirect without a location header');
      }

      current = new URL(location, current);
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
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
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw downloadRejected(url, `content exceeds the ${MAX_DOWNLOAD_BYTES}-byte download limit`);
  }

  if (!response.body) return new Uint8Array(0);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    total += value.byteLength;
    if (total > MAX_DOWNLOAD_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw downloadRejected(url, `content exceeds the ${MAX_DOWNLOAD_BYTES}-byte download limit`);
    }

    chunks.push(value);
  }

  const data = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return data;
}
