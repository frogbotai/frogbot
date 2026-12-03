import { afterEach, describe, expect, it, vi } from 'vitest';

import { createOidc, oidcAccount } from '../../../packages/pieces/piece-oidc/src/index.js';
import { createOkta } from '../../../packages/pieces/piece-okta/src/index.js';

const oauth = { clientId: 'id', clientSecret: 'secret' };

describe('OpenID Connect issuer transport', () => {
  it('refuses a plain-http issuer that is not this machine', () => {
    expect(() => createOidc({ issuer: 'http://idp.example.com', oauth })).toThrow();
    expect(() => createOkta({ issuer: 'http://acme.okta.com', oauth })).toThrow();
  });

  it('still takes https and loopback http issuers', () => {
    expect(() => createOidc({ issuer: 'https://idp.example.com', oauth })).not.toThrow();
    expect(() => createOidc({ issuer: 'http://127.0.0.1:8080/sso', oauth })).not.toThrow();
  });
});

describe('requested userinfo claims', () => {
  const issuer = 'https://claims.idp.example.com';
  const nonce = 'nonce-1';
  const encode = (part: unknown) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const idToken = (extra: Record<string, unknown> = {}) =>
    [
      encode({ alg: 'none' }),
      encode({
        iss: issuer,
        aud: oauth.clientId,
        sub: 'u1',
        nonce,
        exp: Math.floor(Date.now() / 1000) + 600,
        ...extra,
      }),
      'sig',
    ].join('.');

  const lookup = ({
    userinfo,
    claims,
    token = idToken(),
  }: {
    userinfo: Record<string, unknown>;
    claims?: string[];
    token?: string;
  }) => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.endsWith('/.well-known/openid-configuration')) {
          return Promise.resolve(
            Response.json({
              issuer,
              authorization_endpoint: `${issuer}/authorize`,
              token_endpoint: `${issuer}/token`,
              userinfo_endpoint: `${issuer}/userinfo`,
              code_challenge_methods_supported: ['S256'],
            }),
          );
        }

        return Promise.resolve(
          Response.json({
            sub: 'u1',
            email: 'ada@example.com',
            email_verified: true,
            ...userinfo,
          }),
        );
      }),
    );

    return oidcAccount({
      issuer,
      clientId: oauth.clientId,
      tokens: { access_token: 'token', token_type: 'Bearer', id_token: token },
      nonce,
      claims,
      label: 'Okta',
    });
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns a requested groups claim from userinfo', async () => {
    await expect(
      lookup({ userinfo: { groups: ['app-admins', 'app-users'] }, claims: ['groups'] }),
    ).resolves.toEqual({
      id: 'u1',
      label: 'ada@example.com',
      email: 'ada@example.com',
      claims: { groups: ['app-admins', 'app-users'] },
    });
  });

  it('returns no claims when none were requested, even when userinfo sends groups', async () => {
    const account = await lookup({ userinfo: { groups: ['app-admins'] } });

    expect(account).not.toHaveProperty('claims');
  });

  it('refuses the sign-in when a requested claim is missing, naming it', async () => {
    for (const groups of [undefined, null]) {
      await expect(lookup({ userinfo: { groups }, claims: ['groups'] })).rejects.toMatchObject({
        code: 'oauth.account',
        message: 'Okta sent no `groups` claim, so the sign-in was refused.',
      });
    }
  });

  it('refuses a missing claim named like an Object.prototype key', async () => {
    await expect(lookup({ userinfo: {}, claims: ['constructor'] })).rejects.toMatchObject({
      code: 'oauth.account',
      message: 'Okta sent no `constructor` claim, so the sign-in was refused.',
    });
  });

  it('ignores a groups claim that only the unchecked ID token carries', async () => {
    await expect(
      lookup({ userinfo: {}, claims: ['groups'], token: idToken({ groups: ['app-admins'] }) }),
    ).rejects.toMatchObject({ code: 'oauth.account' });
  });

  it('passes a non-array groups claim on, for core to refuse', async () => {
    await expect(
      lookup({ userinfo: { groups: 'app-admins' }, claims: ['groups'] }),
    ).resolves.toMatchObject({ claims: { groups: 'app-admins' } });
  });
});
