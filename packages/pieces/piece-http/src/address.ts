import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

function refused(url: URL, reason: string): Error {
  return new Error(
    `Refused to fetch ${url.href}: ${reason}. Pass allowPrivateNetwork: true to createHttp() to reach internal services.`,
  );
}

/** Throws unless every address the URL's host resolves to is public. */
export async function assertPublicAddress(url: URL): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname)
    ? [hostname]
    : await lookup(hostname, { all: true, verbatim: true }).then(
        (entries) => entries.map((entry) => entry.address),
        () => [],
      );

  if (addresses.length === 0) throw refused(url, 'its host name could not be resolved');
  if (addresses.some(isPrivateAddress)) {
    throw refused(url, 'it resolves to a private, loopback or link-local address');
  }
}

/** True for loopback, RFC 1918, link-local, CGNAT and reserved IPv4 and IPv6 ranges. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIPv4(address);
  if (version === 6) return isPrivateIPv6(address);

  return true;
}

function isPrivateIPv4(address: string): boolean {
  const [a = 0, b = 0, c = 0] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 168) return true;

  return a === 198 && (b === 18 || b === 19);
}

function isPrivateIPv6(address: string): boolean {
  const lower = address.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower)?.[1];
  if (mapped) return isPrivateIPv4(mapped);
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMapped) {
    const high = Number.parseInt(hexMapped[1] ?? '0', 16);
    const low = Number.parseInt(hexMapped[2] ?? '0', 16);

    return isPrivateIPv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }

  if (lower === '::' || lower === '::1') return true;

  return /^(fe[89ab]|f[cd]|ff)/.test(lower);
}
