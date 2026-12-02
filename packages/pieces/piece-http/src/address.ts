import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** The error for a URL whose host is, or resolves to, a private address. */
export class RefusedAddressError extends Error {
  constructor(url: URL | string) {
    super(
      `Refused to fetch ${String(url)}: it resolves to a private, loopback or link-local address. Pass allowPrivateNetwork: true to createHttp() to reach internal services.`,
    );

    this.name = 'RefusedAddressError';
  }
}

/** The error for a host name that doesn't resolve to any address. */
export class UnresolvedHostError extends Error {
  constructor(url: URL | string) {
    super(`Could not fetch ${String(url)}: its host name could not be resolved.`);
    this.name = 'UnresolvedHostError';
  }
}

/** Throws when the URL's host is a private IP address. Host names are checked as they connect. */
export function assertPublicLiteral(url: URL): void {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostname) && isPrivateAddress(hostname)) throw new RefusedAddressError(url);
}

/** Resolves a host name to its addresses, refusing the lot when any is private. */
export async function publicAddresses(
  hostname: string,
): Promise<Array<{ address: string; family: number }>> {
  const addresses = await lookup(hostname, { all: true, verbatim: true }).catch(() => []);
  if (addresses.length === 0) throw new UnresolvedHostError(hostname);
  if (addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new RefusedAddressError(hostname);
  }

  return addresses;
}

/** True for loopback, RFC 1918, link-local, CGNAT and reserved IPv4 and IPv6 ranges. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIPv4(address.split('.').map(Number));
  if (version === 6) return isPrivateIPv6(hextets(address));

  return true;
}

function isPrivateIPv4([a = 0, b = 0, c = 0]: number[]): boolean {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 168) return true;

  return a === 198 && (b === 18 || b === 19);
}

function hextets(address: string): number[] {
  let text = address.toLowerCase().replace(/%.*$/, '');
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number) as [number, number, number, number];
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const [head = '', tail] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];

  return groups.map((group) => Number.parseInt(group, 16) || 0);
}

function embedded(high: number, low: number): number[] {
  return [high >> 8, high & 255, low >> 8, low & 255];
}

function isPrivateIPv6(groups: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  const zeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0;

  if (zeroPrefix && g4 === 0 && (g5 === 0 || g5 === 0xffff)) return isPrivateIPv4(embedded(g6, g7));
  if (zeroPrefix && g4 === 0xffff && g5 === 0) return isPrivateIPv4(embedded(g6, g7));
  if (g0 === 0x64 && g1 === 0xff9b) return isPrivateIPv4(embedded(g6, g7));
  if (g0 === 0x2002) return isPrivateIPv4(embedded(g1, g2));
  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true;
  if ((g0 & 0xff00) === 0xff00) return true;

  return g0 === 0x2001 && g1 === 0xdb8;
}
