import { afterEach, describe, expect, it, vi } from 'vitest';

import { pieceCapabilities } from '../../../packages/frogbot/src/pieces/types.js';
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

describe('requested claims', () => {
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
    logger,
  }: {
    userinfo: Record<string, unknown>;
    claims?: string[];
    token?: string;
    logger?: { warn: (message: string) => void };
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
      logger,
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

  it('returns a requested groups claim that only the checked ID token carries', async () => {
    await expect(
      lookup({ userinfo: {}, claims: ['groups'], token: idToken({ groups: ['app-admins'] }) }),
    ).resolves.toMatchObject({ claims: { groups: ['app-admins'] } });
  });

  it('takes the ID token claim over the userinfo one when both carry it', async () => {
    await expect(
      lookup({
        userinfo: { groups: ['from-userinfo'] },
        claims: ['groups'],
        token: idToken({ groups: ['from-id-token'] }),
      }),
    ).resolves.toMatchObject({ claims: { groups: ['from-id-token'] } });
  });

  it('falls back to userinfo when the ID token claim is null', async () => {
    await expect(
      lookup({
        userinfo: { groups: ['from-userinfo'] },
        claims: ['groups'],
        token: idToken({ groups: null }),
      }),
    ).resolves.toMatchObject({ claims: { groups: ['from-userinfo'] } });
  });

  it('never reads claims from an ID token that fails its checks', async () => {
    await expect(
      lookup({
        userinfo: {},
        claims: ['groups'],
        token: idToken({ groups: ['app-admins'], aud: 'another-app' }),
      }),
    ).rejects.toThrow('returned no valid ID token');
  });

  it('refuses a wrong-type groups claim in the ID token, even when userinfo has a good one', async () => {
    await expect(
      lookup({
        userinfo: { groups: ['app-users'] },
        claims: ['groups'],
        token: idToken({ groups: 'app-admins' }),
      }),
    ).rejects.toMatchObject({ code: 'oauth.account' });
  });

  it('passes an empty groups list on, not as missing', async () => {
    await expect(lookup({ userinfo: { groups: [] }, claims: ['groups'] })).resolves.toMatchObject({
      claims: { groups: [] },
    });
  });

  it('refuses a groups claim that is not a list of names, naming it', async () => {
    for (const groups of ['app-admins', ['app-admins', 7], { admins: true }]) {
      await expect(lookup({ userinfo: { groups }, claims: ['groups'] })).rejects.toMatchObject({
        code: 'oauth.account',
        message:
          "Okta sent a `groups` claim that isn't a list of names, so the sign-in was refused.",
      });
    }
  });

  it('logs the fix for the operator and keeps it out of the error', async () => {
    const warn = vi.fn();
    const refused = lookup({ userinfo: {}, claims: ['groups'], logger: { warn } });

    await expect(refused).rejects.toMatchObject({
      code: 'oauth.account',
      hint: 'Sign in with another account, or check `detail`.',
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`groups`'));
  });
});

describe('scopes for requested claims', () => {
  const required = (method: ReturnType<typeof createOidc>) =>
    method[pieceCapabilities].oauth?.scopes?.required;

  it('asks for the groups scope only on the Okta org authorization server', () => {
    const org = createOkta({ issuer: 'https://acme.okta.com', oauth, claims: ['groups'] });
    const custom = createOkta({
      issuer: 'https://acme.okta.com/oauth2/default',
      oauth,
      claims: ['groups'],
    });

    expect(required(org)).toEqual(['openid', 'email', 'profile', 'groups']);
    expect(required(custom)).toEqual(['openid', 'email', 'profile']);
    expect(required(createOkta({ issuer: 'https://acme.okta.com', oauth }))).toEqual([
      'openid',
      'email',
      'profile',
    ]);
  });

  it('never adds a scope on its own for other OpenID Connect providers', () => {
    expect(
      required(createOidc({ issuer: 'https://login.example.com', oauth, claims: ['groups'] })),
    ).toEqual(['openid', 'email', 'profile']);
  });

  it('requests the scopes listed in `scopes`, once each', () => {
    const custom = createOkta({
      issuer: 'https://acme.okta.com/oauth2/default',
      oauth,
      claims: ['groups'],
      scopes: ['groups'],
    });

    const org = createOkta({
      issuer: 'https://acme.okta.com',
      oauth,
      claims: ['groups'],
      scopes: ['groups'],
    });

    const oidc = createOidc({ issuer: 'https://login.example.com', oauth, scopes: ['app:read'] });

    expect(required(custom)).toEqual(['openid', 'email', 'profile', 'groups']);
    expect(required(org)).toEqual(['openid', 'email', 'profile', 'groups']);
    expect(required(oidc)).toEqual(['openid', 'email', 'profile', 'app:read']);
    expect(oidc[pieceCapabilities].oauth?.scopes?.catalog).toMatchObject({
      'app:read': 'app:read',
    });
  });

  it('refuses claims or scopes that are not distinct, non-empty names without spaces at boot', () => {
    for (const claims of ['groups', [''], ['groups', 'groups'], [7], ['a b']]) {
      expect(() =>
        createOidc({ issuer: 'https://login.example.com', oauth, claims: claims as string[] }),
      ).toThrow('`claims` must be a list of distinct, non-empty names without spaces.');
    }

    expect(() =>
      createOkta({ issuer: 'https://acme.okta.com', oauth, scopes: ['groups', 'groups'] }),
    ).toThrow('`scopes` must be a list of distinct, non-empty names without spaces.');
  });
});
