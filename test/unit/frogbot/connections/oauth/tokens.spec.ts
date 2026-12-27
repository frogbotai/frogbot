import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { RequestContext } from 'payload';
import { afterEach, assert, describe, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { saveOAuthConnection } from '../../../../../packages/frogbot/src/connections/oauth/save.js';
import {
  exchangeOAuthCode,
  lookupOAuthAccount,
  oauthAuth,
  oauthTokenMetadata,
  parseOAuthAccount,
  parseOAuthTokens,
  refreshOAuthTokens,
} from '../../../../../packages/frogbot/src/connections/oauth/tokens.js';
import { frogbotError } from '../../../../../packages/frogbot/src/errors/catalog.js';
import type { OAuthTokens } from '../../../../../packages/frogbot/src/pieces/types.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';
import { connectionSetup, definition, setup } from './fixtures.js';

describe('OAuth token and account transport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('exchanges the code with the callback, app credentials and verifier, retaining vendor fields', async () => {
    const { piece } = setup();
    const fetch = vi.fn(() =>
      Promise.resolve(
        Response.json({
          access_token: 'fresh',
          expires_in: '3600',
          refresh_token: 'refresh',
          vendor: { tenant: ['one'] },
        }),
      ),
    );

    vi.stubGlobal('fetch', fetch);
    const tokens = await exchangeOAuthCode({
      piece,
      code: 'code',
      callbackUrl: 'https://app.test/callback',
      verifier: 'v'.repeat(43),
    });

    expect(tokens).toEqual({
      access_token: 'fresh',
      expires_in: 3600,
      refresh_token: 'refresh',
      vendor: { tenant: ['one'] },
    });

    const [url, request] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('https://provider.test/token');
    expect(Object.fromEntries(request.body as URLSearchParams)).toEqual({
      grant_type: 'authorization_code',
      code: 'code',
      redirect_uri: 'https://app.test/callback',
      client_id: 'client',
      client_secret: 'secret',
      code_verifier: 'v'.repeat(43),
    });
    expect(request).toMatchObject({
      method: 'POST',
      redirect: 'error',
    });
    expect(new Headers(request.headers).get('accept')).toBe('application/json');
    expect(new Headers(request.headers).has('authorization')).toBe(false);
    expect(request.signal).toBeInstanceOf(AbortSignal);
  });

  it('exchanges the code with HTTP Basic app credentials outside the request body', async () => {
    const { piece } = setup(
      {
        ...definition,
        oauth: { ...definition.oauth, tokenEndpointAuthMethod: 'client_secret_basic' },
      },
      { clientId: 'client:id %é', clientSecret: 'secret:% snow☃' },
    );

    const fetch = vi.fn(() => Promise.resolve(Response.json({ access_token: 'fresh' })));
    vi.stubGlobal('fetch', fetch);

    await exchangeOAuthCode({
      piece,
      code: 'code',
      callbackUrl: 'https://app.test/callback',
      verifier: 'v'.repeat(43),
    });

    const [, request] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(new Headers(request.headers).get('authorization')).toBe(
      `Basic ${Buffer.from('client%3Aid+%25%C3%A9:secret%3A%25+snow%E2%98%83').toString('base64')}`,
    );
    expect(Object.fromEntries(request.body as URLSearchParams)).toEqual({
      grant_type: 'authorization_code',
      code: 'code',
      redirect_uri: 'https://app.test/callback',
      code_verifier: 'v'.repeat(43),
    });
  });

  it.each([undefined, 'short', 'a'.repeat(129), '!'.repeat(43)])(
    'rejects missing or invalid PKCE verifier %s before transport',
    async (verifier) => {
      const { piece } = setup();
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);

      await expect(
        exchangeOAuthCode({
          piece,
          code: 'code',
          callbackUrl: 'https://app.test/callback',
          verifier,
        }),
      ).rejects.toMatchObject({ code: 'oauth.tokens' });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    null,
    [],
    {},
    { access_token: '' },
    { access_token: '   ' },
    { access_token: 1 },
    { access_token: 'token', expires_in: -1 },
    { access_token: 'token', expires_in: 'NaN' },
    { access_token: 'token', expires_in: '' },
    { access_token: 'token', expires_in: null },
    { access_token: 'token', expires_in: Infinity },
    { access_token: 'token', expires_in: 1e20 },
    { access_token: 'token', refresh_token: null },
    { access_token: 'token', scope: ['read'] },
    { access_token: 'token', token_type: false },
    { access_token: 'token', error: 'secret-error' },
    { access_token: 'token', error_description: 'secret-error' },
    { access_token: 'token', vendor: { fn() {} } },
  ])('rejects malformed token response %j with a redacted error', (value) => {
    expect(() => parseOAuthTokens(value)).toThrow(
      expect.objectContaining({ code: 'oauth.tokens' }),
    );
  });

  it.each(['http', 'json', 'oauth', 'network'])('redacts %s exchange errors', async (kind) => {
    const { piece } = setup();

    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        if (kind === 'network') return Promise.reject(new Error('secret-error'));
        if (kind === 'json') return Promise.resolve(new Response('secret-error'));

        return Promise.resolve(
          Response.json(
            { error: 'invalid_grant', error_description: 'secret-error' },
            { status: kind === 'http' ? 400 : 200 },
          ),
        );
      }),
    );

    await expect(
      exchangeOAuthCode({
        piece,
        code: 'code',
        callbackUrl: 'https://app.test/callback',
        verifier: 'v'.repeat(43),
      }),
    ).rejects.toThrow(expect.objectContaining({ code: 'oauth.tokens' }));
  });

  it('times out an unresponsive transport and aborts the request', async () => {
    vi.useFakeTimers();
    const { piece } = setup();
    let signal!: AbortSignal;

    vi.stubGlobal(
      'fetch',
      vi.fn((_url, request) => {
        signal = request.signal;

        return new Promise(() => {});
      }),
    );

    const pending = exchangeOAuthCode({
      piece,
      code: 'code',
      callbackUrl: 'https://app.test/callback',
      verifier: 'v'.repeat(43),
    });

    const outcome = pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(15_000);

    expect(await outcome).toMatchObject({ code: 'oauth.tokens' });
    expect(signal.aborted).toBe(true);
  });

  it.each([
    ['account', 'deadline'],
    ['account', 'request'],
    ['account', 'lease'],
    ['refresh', 'deadline'],
    ['refresh', 'request'],
    ['refresh', 'lease'],
  ] as const)(
    'aborts actual %s callback fetch on %s cancellation while retaining the request',
    async (operation, cancellation) => {
      const server = createServer();
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      vi.useFakeTimers();
      const requestAbort = new AbortController();
      const leaseAbort = new AbortController();
      let received!: FrogBotRequest;
      let transport!: Promise<Response>;
      const run = async ({ req }: { req: FrogBotRequest }) => {
        received = req;

        transport = fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, {
          signal: req.signal,
        });

        await transport;
      };

      const fixture = setup({
        ...definition,
        oauth: {
          ...definition.oauth,
          account: async (args: { req: FrogBotRequest }) => {
            await run(args);

            return { id: 'id', label: 'label' };
          },
          refresh: async (args) => {
            await run(args);

            return { access_token: 'fresh' };
          },
        },
      });

      const context: RequestContext = { tenant: 'one' };
      const req = Object.assign(
        new Request('https://app.test/callback', {
          method: 'POST',
          body: JSON.stringify({ value: 'body' }),
          headers: { 'content-type': 'application/json' },
          signal: requestAbort.signal,
        }),
        {
          user: fixture.req.user,
          context,
          frogbot: {},
          transactionID: 'transaction',
        },
      ) as FrogBotRequest;

      const metadata = Symbol('metadata');
      Object.defineProperty(req, metadata, { value: { hidden: true } });
      const accepted = once(server, 'request');
      const outcome = (operation === 'account' ? lookupOAuthAccount : refreshOAuthTokens)({
        piece: fixture.piece,
        tokens: { access_token: 'old' },
        req,
        signal: leaseAbort.signal,
      }).catch((error: unknown) => error);

      onTestFinished(async () => {
        requestAbort.abort();
        server.closeAllConnections();

        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      });

      await accepted;
      assert(received instanceof Request);

      expect(received).not.toBe(req);
      expect(received.context).toBe(req.context);
      expect(received.frogbot).toBe(req.frogbot);
      expect(received.user).toBe(req.user);
      expect(received.headers).toBe(req.headers);
      expect(received.url).toBe(req.url);
      expect(received.transactionID).toBe('transaction');
      expect(Reflect.get(received, metadata)).toBe(Reflect.get(req, metadata));
      expect(await received.clone().json()).toEqual({ value: 'body' });
      expect(await received.json()).toEqual({ value: 'body' });
      expect(req.bodyUsed).toBe(true);
      expect(received.signal).not.toBe(req.signal);

      const fetchOutcome = transport.catch((error: unknown) => error);
      const cancel = {
        deadline: () => vi.advanceTimersByTimeAsync(15_000),
        request: () => requestAbort.abort(),
        lease: () => leaseAbort.abort(),
      };

      await cancel[cancellation]();

      expect(await outcome).toMatchObject({
        code: operation === 'account' ? 'oauth.account' : 'oauth.tokens',
      });
      expect(await fetchOutcome).toMatchObject({ name: 'AbortError' });
      expect(received.signal.aborted).toBe(true);
      expect(req.signal?.aborted).toBe(cancellation === 'request');
    },
  );

  it('constructs the account client from freshly parsed auth and factory options without resolving credentials', async () => {
    const client = vi.fn(({ auth, options }) => ({ token: auth.token, region: options.region }));
    const account = vi.fn(({ client }) =>
      Promise.resolve({
        id: client.token,
        label: client.region,
        email: 'user@example.test',
      }),
    );

    const { piece, req } = setup({
      ...definition,
      client,
      oauth: { ...definition.oauth, account },
    });

    const existingClient = vi
      .spyOn(piece, 'client')
      .mockRejectedValue(new Error('must not resolve existing credentials'));

    const tokens = { access_token: 'freshly-exchanged' };

    await expect(lookupOAuthAccount({ piece, tokens, req })).resolves.toEqual({
      id: 'freshly-exchanged',
      label: 'west',
      email: 'user@example.test',
    });
    expect(client).toHaveBeenCalledWith({
      auth: { token: 'freshly-exchanged' },
      options: { region: 'west' },
    });
    expect(account).toHaveBeenCalledWith({
      tokens,
      client: { token: 'freshly-exchanged', region: 'west' },
      req,
    });
    expect(existingClient).not.toHaveBeenCalled();
  });

  it('validates auth even without account lookup and rejects malformed accounts', async () => {
    const { piece, req } = setup();

    await expect(
      lookupOAuthAccount({ piece, req, tokens: { access_token: 'fresh' } }),
    ).resolves.toBeUndefined();

    const invalid = setup({
      ...definition,
      oauth: {
        ...definition.oauth,
        account: () => Promise.resolve({ id: '', label: 'secret-error' }),
      },
    });

    await expect(
      lookupOAuthAccount({ ...invalid, tokens: { access_token: 'fresh' } }),
    ).rejects.toMatchObject({
      code: 'oauth.account',
      message: "Couldn't read the signed-in account from Example.",
      cause: expect.anything(),
    });

    const auth = setup({
      ...definition,
      oauth: { ...definition.oauth, toAuth: () => ({ token: '' }) },
    });

    await expect(
      lookupOAuthAccount({ ...auth, tokens: { access_token: 'fresh' } }),
    ).rejects.toMatchObject({ code: 'oauth.tokens' });
  });

  it('keeps account claims, and refuses a groups claim that is not a list of strings', () => {
    expect(
      parseOAuthAccount({ id: 'a', label: 'A', claims: { groups: ['admins'], dept: 'ops' } }),
    ).toEqual({ id: 'a', label: 'A', claims: { groups: ['admins'], dept: 'ops' } });

    for (const groups of ['admins', [1], { admins: true }]) {
      expect(() => parseOAuthAccount({ id: 'a', label: 'A', claims: { groups } })).toThrow(
        expect.objectContaining({
          code: 'oauth.claims',
          message: expect.stringContaining('`groups`'),
        }),
      );
    }
  });

  it('refuses more than 1,000 groups, or a group name over 256 characters', () => {
    const many = Array.from({ length: 1001 }, (_, index) => `group-${index}`);

    expect(() => parseOAuthAccount({ id: 'a', label: 'A', claims: { groups: many } })).toThrow(
      expect.objectContaining({ code: 'oauth.claims', message: expect.stringContaining('1,000') }),
    );
    expect(() =>
      parseOAuthAccount({ id: 'a', label: 'A', claims: { groups: ['x'.repeat(257)] } }),
    ).toThrow(
      expect.objectContaining({ code: 'oauth.claims', message: expect.stringContaining('256') }),
    );
  });

  it('names the method in a refused claim and warns the operator with the request id', async () => {
    const many = Array.from({ length: 1001 }, (_, index) => `group-${index}`);
    const { piece, req } = setup({
      ...definition,
      oauth: {
        ...definition.oauth,
        account: () => Promise.resolve({ id: 'a', label: 'A', claims: { groups: many } }),
      },
    });

    const warn = vi.fn();
    const request = {
      ...req,
      headers: new Headers({ 'x-request-id': 'req-claims' }),
      frogbot: { logger: { warn } },
    } as unknown as FrogBotRequest;

    await expect(
      lookupOAuthAccount({ piece, req: request, tokens: { access_token: 'fresh' } }),
    ).rejects.toMatchObject({
      code: 'oauth.claims',
      status: 403,
      message:
        '`configured` sent a `groups` claim with more than 1,000 groups, so the sign-in was refused.',
    });
    expect(warn).toHaveBeenCalledWith(
      { requestId: 'req-claims', method: 'configured', claim: 'groups' },
      expect.stringContaining('`configured` sign-in refused'),
    );
  });

  it("passes a recipe's own oauth.account or oauth.claims error through with its detail", async () => {
    for (const code of ['oauth.account', 'oauth.claims'] as const) {
      const { piece, req } = setup({
        ...definition,
        oauth: {
          ...definition.oauth,
          account: () =>
            Promise.reject(frogbotError(code, { detail: 'Okta sent no `groups` claim.' })),
        },
      });

      await expect(
        lookupOAuthAccount({ piece, req, tokens: { access_token: 'fresh' } }),
      ).rejects.toMatchObject({ code, message: 'Okta sent no `groups` claim.' });
    }
  });

  it('stores no claims with a linked account', async () => {
    const fixture = await connectionSetup(definition);

    Object.assign(fixture.frogbot, { findByID: vi.fn(() => Promise.resolve({ id: 'owner' })) });

    await saveOAuthConnection({
      req: fixture.req,
      piece: fixture.piece,
      holder: { owner: { id: 'owner', collection: 'users' } },
      tokens: { access_token: 'fresh' },
      account: { id: 'account', label: 'Account', claims: { groups: ['admins'] } },
    });

    expect(fixture.row()?.account).toEqual({ id: 'account', label: 'Account' });
  });

  it('parses OAuth auth with oauth.auth when the recipe sets one', () => {
    const tokenOnly = z.object({ token: z.string().startsWith('oauth-') });
    const { piece } = setup({
      ...definition,
      oauth: {
        ...definition.oauth,
        auth: tokenOnly,
        toAuth: ({ tokens }) => ({ token: `oauth-${tokens.access_token}` }),
      },
    });

    expect(oauthAuth({ piece, tokens: { access_token: 'fresh' } })).toEqual({
      token: 'oauth-fresh',
    });

    const strict = setup({
      ...definition,
      oauth: { ...definition.oauth, auth: tokenOnly },
    });

    expect(() => oauthAuth({ piece: strict.piece, tokens: { access_token: 'fresh' } })).toThrow(
      expect.objectContaining({ code: 'oauth.tokens' }),
    );
  });

  it('refreshes using the app and preserves omitted refresh tokens, scope and vendor fields', async () => {
    const fixture = setup();
    const fetch = vi.fn(() =>
      Promise.resolve(Response.json({ access_token: 'fresh', expires_in: 3600, new_vendor: true })),
    );

    vi.stubGlobal('fetch', fetch);
    const tokens = await refreshOAuthTokens({
      ...fixture,
      tokens: {
        access_token: 'old',
        refresh_token: 'refresh',
        scope: 'read',
        vendor: { tenant: 'one' },
      },
    });

    expect(tokens).toEqual({
      access_token: 'fresh',
      refresh_token: 'refresh',
      scope: 'read',
      vendor: { tenant: 'one' },
      new_vendor: true,
      expires_in: 3600,
    });

    const [, request] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(Object.fromEntries(request.body as URLSearchParams)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh',
      client_id: 'client',
      client_secret: 'secret',
    });
  });

  it('uses recipe refresh and never extends an old expires_in when omitted', async () => {
    const custom: OAuthTokens = { access_token: 'custom' };
    Object.assign(custom, { refresh_token: undefined });
    const refresh = vi.fn(() => Promise.resolve(custom));
    const fixture = setup({ ...definition, oauth: { ...definition.oauth, refresh } });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const current = {
      access_token: 'old',
      refresh_token: 'refresh',
      expires_in: 300,
      vendor: true,
    };

    const tokens = await refreshOAuthTokens({ ...fixture, tokens: current });

    expect(refresh).toHaveBeenCalledWith({
      tokens: current,
      req: fixture.req,
      app: { clientId: 'client', clientSecret: 'secret' },
    });
    expect(tokens).toEqual({ access_token: 'custom', refresh_token: 'refresh', vendor: true });
    expect(oauthTokenMetadata({ tokens, scopes: ['read'] })).toEqual({
      scopes: ['read'],
      expiresAt: null,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('splits granted scopes on commas and whitespace', () => {
    for (const scope of ['repo,gist', 'repo, gist', ' repo  gist ', 'repo,,gist,repo']) {
      expect(oauthTokenMetadata({ tokens: { access_token: 'token', scope } }).scopes).toEqual([
        'repo',
        'gist',
      ]);
    }
  });

  it.each([
    [{ access_token: 'fresh', refresh_token: 'refresh' }, '2026-01-01T00:15:00.000Z'],
    [
      { access_token: 'fresh', refresh_token: 'refresh', expires_in: 60 },
      '2026-01-01T00:01:00.000Z',
    ],
  ])(
    'saves the expiry from expires_in, else the recipe tokenLifetime (%j)',
    async (tokens, expiresAt) => {
      vi.useFakeTimers({ now: Date.parse('2026-01-01T00:00:00Z'), toFake: ['Date'] });
      const fixture = await connectionSetup({
        ...definition,
        oauth: { ...definition.oauth, tokenLifetime: 15 * 60 },
      });

      Object.assign(fixture.frogbot, { findByID: vi.fn(() => Promise.resolve({ id: 'owner' })) });

      await saveOAuthConnection({
        req: fixture.req,
        piece: fixture.piece,
        holder: { owner: { id: 'owner', collection: 'users' } },
        tokens,
        account: { id: 'account', label: 'Account' },
      });

      expect(fixture.row()?.expiresAt).toBe(expiresAt);
    },
  );

  it('refreshes with HTTP Basic app credentials outside the request body', async () => {
    const fixture = setup(
      {
        ...definition,
        oauth: { ...definition.oauth, tokenEndpointAuthMethod: 'client_secret_basic' },
      },
      { clientId: 'client:id %é', clientSecret: 'secret:% snow☃' },
    );

    const fetch = vi.fn(() => Promise.resolve(Response.json({ access_token: 'fresh' })));
    vi.stubGlobal('fetch', fetch);

    await refreshOAuthTokens({
      ...fixture,
      tokens: { access_token: 'old', refresh_token: 'refresh' },
    });

    const [, request] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(new Headers(request.headers).get('authorization')).toBe(
      `Basic ${Buffer.from('client%3Aid+%25%C3%A9:secret%3A%25+snow%E2%98%83').toString('base64')}`,
    );
    expect(Object.fromEntries(request.body as URLSearchParams)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh',
    });
  });
});
