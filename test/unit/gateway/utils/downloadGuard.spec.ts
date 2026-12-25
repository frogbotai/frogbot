import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertPublicHttpsUrl,
  guardedDownload,
  isPrivateAddress,
} from '../../../../packages/gateway/src/utils/downloadGuard.js';
import { privateAddresses, publicAddresses } from '../../../__helpers/shared/privateAddresses.js';

describe('isPrivateAddress', () => {
  it.each(privateAddresses)('flags %s as private', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(publicAddresses)('allows %s as public', (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });

  it('treats non-IP strings as unsafe', () => {
    expect(isPrivateAddress('not-an-ip')).toBe(true);
  });
});

describe('assertPublicHttpsUrl', () => {
  it('rejects http URLs', async () => {
    await expect(assertPublicHttpsUrl(new URL('http://example.com/'))).rejects.toThrow(
      'scheme "http:" is not allowed',
    );
  });

  it('rejects file URLs', async () => {
    await expect(assertPublicHttpsUrl(new URL('file:///etc/passwd'))).rejects.toThrow(
      'scheme "file:" is not allowed',
    );
  });

  it('rejects https URLs with a private literal IPv4 host', async () => {
    await expect(assertPublicHttpsUrl(new URL('https://169.254.169.254/'))).rejects.toThrow(
      'private, loopback, or link-local',
    );
  });

  it('rejects https URLs with a loopback IPv6 host', async () => {
    await expect(assertPublicHttpsUrl(new URL('https://[::1]:8443/'))).rejects.toThrow(
      'private, loopback, or link-local',
    );
  });

  it('accepts https URLs with a public literal IP host (no DNS needed)', async () => {
    await expect(assertPublicHttpsUrl(new URL('https://93.184.216.34/'))).resolves.toBeUndefined();
  });

  it('throws a 400 gateway error', async () => {
    const error = await assertPublicHttpsUrl(new URL('http://127.0.0.1/')).catch(
      (err: unknown) => err,
    );

    expect(error).toMatchObject({ status: 400, code: 'invalid_request_body' });
  });
});

describe('guardedDownload', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const tooBig = 21 * 1024 * 1024;

  it.each([
    ['says so up front', () => new Response('x', { headers: { 'content-length': `${tooBig}` } })],
    ['streams past the cap', () => new Response(new Blob([new Uint8Array(tooBig)]).stream())],
  ])('rejects a file over 20 MB that %s', async (_, respond) => {
    vi.stubGlobal('fetch', () => Promise.resolve(respond()));

    await expect(
      guardedDownload([{ url: new URL('https://93.184.216.34/'), isUrlSupportedByModel: false }]),
    ).rejects.toMatchObject({ status: 400, message: expect.stringContaining('download limit') });
  });

  it('passes through model-supported URLs without validating or fetching', async () => {
    const result = await guardedDownload([
      { url: new URL('http://169.254.169.254/'), isUrlSupportedByModel: true },
    ]);

    expect(result).toEqual([null]);
  });

  it('rejects unsupported URLs that fail the SSRF gate', async () => {
    await expect(
      guardedDownload([{ url: new URL('http://127.0.0.1:8080/'), isUrlSupportedByModel: false }]),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_request_body' });
  });
});
