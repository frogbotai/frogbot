import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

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

/** The error for a URL whose host is, or resolves to, a private address. */
export class RefusedAddressError extends Error {
  constructor(url: URL | string) {
    super(
      `Refused to fetch ${String(url)}: it resolves to a private, loopback or link-local address. Create the piece with allowPrivateNetwork: true to reach internal services.`,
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

/** True for loopback, RFC 1918, link-local, CGNAT and reserved IPv4 and IPv6 ranges, and for anything but an IP. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);

  return version === 0 || blocked.check(address, version === 6 ? 'ipv6' : 'ipv4');
}
